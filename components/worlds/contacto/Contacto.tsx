"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Playwrite_CO } from "next/font/google";
import Phrase from "@/components/shell/Phrase";
import { useContextRestarts } from "@/hooks/use-context-restarts";
import { useTextOnTop } from "@/hooks/use-header";
import { useLanguage } from "@/hooks/use-language";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useMessage, type Field } from "@/hooks/use-message";
import { useNear } from "@/hooks/use-near";
import { useTravel } from "@/hooks/use-travel";
import { links } from "@/lib/content";
import { PASS, STAY, Sand, type Point, type Rect } from "@/lib/contacto/sand";
import { everyFrame } from "@/lib/frames";
import { PACE, paceOf } from "@/lib/pace";
import { fill } from "@/lib/text";
import css from "./contacto.module.css";

// The handwriting that is taught at school in Colombia.
const playwrite = Playwrite_CO({ weight: "400", variable: "--font-playwrite" });

const MAX_PIXELS = 2_600_000;
/** Seconds to write the word and to blow it away. */
const WRITING = 1.9;
const GUST = 0.9;
/** The gust goes on past the word, until its last furrow is full. */
const GUST_PAST = 330;
/** Half the width of the furrows, in pixels: of a pointer that goes by, of one that presses, of a finger, and under a field. */
const HALF = { hover: 4.5, press: 13, finger: 8, line: 2, focus: 5 };
/** Where a touch screen says that the sand can be drawn on, as a part of its height: there is nothing to read there. */
const HINT_AT = 0.17;
/** Height of the header, in pixels. */
const HEADER = 56;
/** Room between a field and its line, in pixels. */
const UNDER = 7;
/** Pixels per second that the wind takes from the furrows of the visitor. */
const BREEZE = 2.4;
/**
 * What the last world gets to is seen from above, with the light on top of it: the dunes are
 * small and have no shadows. While it comes closer the light goes down to one side.
 */
const LIGHT_FROM = -2.45;
const ABOVE = { tall: 2.4, near: 0.3 };
const HERE = { tall: 0.5, near: 1 };
/** Screens in which it comes closer, and after which the word is written. */
const LANDING = { from: PACE.contacto.opens * 0.65, to: PACE.contacto.opens };
const ARRIVES = PACE.contacto.opens * 0.91;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

export default function Contacto() {
  const { t: { contacto } } = useLanguage();
  const { form: copy } = contacto;
  const { ready, status, wrong, sent, submit, correct } = useMessage();
  const still = useMedia(REDUCED_MOTION);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const near = useNear(section);
  const restarts = useContextRestarts(canvas);

  const [flat, setFlat] = useState(false);
  const [painted, setPainted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [onTop, setOnTop] = useState(false);
  useTextOnTop(onTop);

  const word = status === "sent" && sent ? fill(contacto.thanks, { name: sent.name.split(" ")[0].slice(0, 14) }) : contacto.word;
  /** What the drawing loop reads: it lives outside React because it changes on every frame. */
  const scene = useRef({ visible: false, stale: true, ...HERE, arrived: false, word: "", focused: null as Element | null, relined: true, windy: 0, finger: null as Point | null, strokes: [] as { from: Point; to: Point; half: number }[] });
  useEffect(() => {
    scene.current.word = word;
  }, [word]);

  useTravel(section, (screens, visible) => {
    const state = scene.current;
    const timeline = !still && CSS.supports("animation-timeline: view()");
    state.visible = visible;
    if (visible && (!timeline || screens > ARRIVES)) state.arrived = true;
    setOnTop(place.current!.getBoundingClientRect().bottom < HEADER);
    const t = timeline ? Math.min(1, Math.max(0, (screens - LANDING.from) / (LANDING.to - LANDING.from))) : 1;
    // It slows down as it lands.
    const landed = 1 - (1 - t) ** 2;
    const tall = ABOVE.tall * (HERE.tall / ABOVE.tall) ** landed;
    if (tall !== state.tall) state.stale = true;
    state.tall = tall;
    state.near = ABOVE.near * (HERE.near / ABOVE.near) ** landed;
  });

  useEffect(() => {
    const el = canvas.current;
    const box = stage.current;
    if (!near || !el || !box) return;
    const family = getComputedStyle(box).getPropertyValue("--font-playwrite").split(",")[0];
    let sand: Sand | null = null;
    let stop = () => {};
    let last = 0;
    let cancelled = false;
    let spread = false;
    /** The word on the sand, and how far the finger and the wind have gone, from 0 to 1. */
    const writing = { word: "", ready: false, written: 0, erased: 0, preparing: false, read: "" };

    const inside = (part: Element): Rect => {
      const { left, top, width, height } = part.getBoundingClientRect();
      const origin = box.getBoundingClientRect();
      return { left: left - origin.left, top: top - origin.top, width, height };
    };

    const settle = () => {
      const { clientWidth: width, clientHeight: height } = box;
      sand!.spread({ width, height, ratio: Math.min(devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height))), word: inside(place.current!), text: inside(page.current!) });
      spread = true;
      Object.assign(writing, { word: "", ready: false, erased: 0 });
      scene.current.relined = scene.current.stale = true;
    };

    /** The furrow under each field, deeper where the visitor is writing. */
    const rule = () => {
      sand!.smooth(STAY);
      for (const field of box.querySelectorAll("[data-surco]")) {
        const { left, top, width, height } = inside(field);
        const y = top + height + UNDER;
        sand!.furrow({ x: left + 3, y }, { x: left + width - 3, y }, field === scene.current.focused ? HALF.focus : HALF.line, STAY);
      }
    };

    const prepare = () => {
      const wanted = scene.current.word;
      writing.preparing = true;
      sand!.prepare(wanted).then((done) => {
        writing.preparing = false;
        if (!done || cancelled) return;
        // It is only written once: after a change of size, it is already there.
        Object.assign(writing, { word: wanted, ready: true, erased: 0, written: still || writing.read === wanted ? 1 : 0 });
        scene.current.stale = true;
      });
    };

    const draw = (now: number) => {
      const seconds = Math.min(0.05, (now - last) / 1000);
      last = now;
      const state = scene.current;
      if (!sand?.ready || (!state.visible && !state.stale)) return;
      if (!spread) settle();
      let moved = state.stale;

      if (!writing.ready) {
        if (!writing.preparing) prepare();
      } else if (writing.word !== state.word) {
        writing.erased = still ? 1 : Math.min(1, writing.erased + seconds / GUST);
        if (writing.erased === 1) writing.ready = false;
        moved = true;
      } else if (writing.written < 1 && state.arrived) {
        writing.written = Math.min(1, writing.written + seconds / WRITING);
        if (writing.written === 1) writing.read = writing.word;
        moved = true;
      }
      if (state.relined) {
        rule();
        state.relined = false;
        moved = true;
      }
      if (state.windy > 0) {
        sand.blow(BREEZE * seconds);
        state.windy -= BREEZE * seconds;
        moved = true;
      }
      for (const { from, to, half } of state.strokes.splice(0)) {
        sand.furrow(from, to, half, PASS);
        state.windy = Math.max(state.windy, half + 22);
        moved = true;
      }
      if (!moved) return;
      const span = sand.span ?? { from: 0, to: 0 };
      const across = span.to - span.from;
      sand.draw(
        { from: LIGHT_FROM, tall: state.tall, near: state.near },
        writing.ready ? span.from + (across + 60) * ease(writing.written) : span.from - 200,
        writing.erased ? span.from + (across + GUST_PAST) * writing.erased : -1e4,
      );
      state.stale = false;
      setPainted(true);
    };

    const resized = new ResizeObserver(() => { spread = false; scene.current.stale = true; });
    // The message grows with what is written in it.
    const grown = new ResizeObserver(() => { scene.current.relined = true; });
    document.fonts.load(`400 100px ${family}`, "Escríbeme").catch(() => undefined).then(() => {
      if (cancelled) return;
      sand = Sand.create(el, family);
      if (!sand) return setFlat(true);
      resized.observe(box);
      grown.observe(page.current!);
      box.querySelectorAll("[data-surco]").forEach((field) => grown.observe(field));
      stop = everyFrame(draw, () => setFlat(true));
    });
    return () => {
      cancelled = true;
      sand?.dispose();
      resized.disconnect();
      grown.disconnect();
      stop();
    };
  }, [near, restarts, still]);

  /**
   * A finger over the sand leaves a furrow; a pointer that only goes by, a scratch. The mouse selects the text instead. On a phone
   * there is text almost everywhere, so a finger draws under it.
   */
  const touch = ({ clientX, clientY, buttons, pointerType, target, type }: PointerEvent) => {
    const state = scene.current;
    const { left, top } = stage.current!.getBoundingClientRect();
    const to = { x: clientX - left, y: clientY - top };
    const finger = pointerType === "touch";
    const text = (target as Element).closest("[data-pagina]");
    const pressed = buttons > 0;
    if ((finger ? target === document.activeElement : text) || (still && !pressed) || (pointerType !== "mouse" && !pressed)) {
      state.finger = null;
      return;
    }
    if (pressed && state.finger && !drawn) setDrawn(true);
    if ((type === "pointerdown" && !text) || state.finger) state.strokes.push({ from: state.finger ?? to, to, half: finger ? HALF.finger : pressed ? HALF.press : HALF.hover });
    state.finger = to;
  };
  const lift = () => {
    scene.current.finger = null;
  };

  // A finger draws where the page has nowhere to go: sideways, and upwards once it has come to its end. In the field that is
  // being written, it moves the caret.
  useEffect(() => {
    const box = stage.current;
    if (!box) return;
    let start: Point | null = null;
    let drawing = false;
    const begin = ({ touches, target }: TouchEvent) => {
      drawing = false;
      start = touches.length === 1 && target !== document.activeElement ? { x: touches[0].clientX, y: touches[0].clientY } : null;
    };
    const keep = (event: TouchEvent) => {
      if (!start || !event.cancelable) return;
      const [{ clientX, clientY }] = event.touches;
      const up = start.y - clientY;
      const ended = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
      drawing ||= Math.abs(clientX - start.x) > Math.abs(up) || (ended && up > 0);
      if (drawing) event.preventDefault();
    };
    box.addEventListener("touchstart", begin, { passive: true });
    box.addEventListener("touchmove", keep, { passive: false });
    return () => {
      box.removeEventListener("touchstart", begin);
      box.removeEventListener("touchmove", keep);
    };
  }, []);

  const focus = (field: Element | null) => {
    scene.current.focused = field;
    scene.current.relined = true;
  };

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(links.email);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      location.href = `mailto:${links.email}`;
    }
  };

  const field = (name: Field, before: string, input: (props: object) => ReactNode) => (
    <div className={css.renglon} data-campo={name}>
      <label htmlFor={`contacto-${name}`}>{before}</label>
      {input({
        id: `contacto-${name}`,
        name,
        required: true,
        placeholder: copy[name].hint,
        "aria-label": copy[name].label,
        "aria-invalid": wrong.includes(name) || undefined,
        "aria-describedby": wrong[0] === name ? "contacto-aviso" : undefined,
        "data-surco": true,
        onInput: () => correct(name),
        onFocus: (event: { currentTarget: Element }) => focus(event.currentTarget),
        onBlur: () => focus(null),
      })}
    </div>
  );

  return (
    <section ref={section} className={`mundo ${css.mundo} ${playwrite.variable}`} style={paceOf("contacto")} data-mundo="contacto" aria-labelledby="contacto-titulo" onPointerDown={touch} onPointerMove={touch} onPointerUp={lift} onPointerCancel={lift} onPointerLeave={lift}>
      <span id="contacto" className="ancla" />
      <div ref={stage} className={`escena ${css.escena}`}>
        <div className={css.arena} data-mano={drawn || !painted || flat ? undefined : contacto.hand} data-mano-alto={HINT_AT}>
          <canvas ref={canvas} aria-hidden="true" hidden={flat} data-lista={(painted && !flat) || undefined} />
          <h2 id="contacto-titulo" className="solo-lector">{contacto.word}</h2>
          <div ref={place} className={css.palabra} aria-hidden="true"><span>{word}</span></div>

          <div ref={page} className={css.pagina} data-pagina data-mano="">
            <form onSubmit={submit} noValidate>
              {field("name", copy.hello, (props) => <input type="text" maxLength={100} autoComplete="name" {...props} />)}
              {field("message", copy.about, (props) => <textarea rows={1} maxLength={5000} {...props} />)}
              {field("email", copy.reply, (props) => <input type="email" maxLength={200} autoComplete="email" {...props} />)}
              <input className={css.trampa} type="text" name="company" tabIndex={-1} autoComplete="off" aria-hidden="true" />
              <div className={css.envio}>
                <button type="submit" disabled={!ready || status === "sending"}>{status === "sending" ? copy.sending : copy.send}</button>
                <p id="contacto-aviso" role="status">
                  {wrong.length > 0 && copy[wrong[0]].missing}
                  {status === "sent" && sent && fill(copy.sent, { email: sent.email })}
                  {status === "failed" && fill(copy.failed, { email: links.email })}
                </p>
              </div>
            </form>
            <div className={css.datos}>
              <p>{contacto.open}</p>
              <p>
                <Phrase of={contacto.elsewhere} />
                <button type="button" onClick={copyEmail}>{links.email}</button>
                <span role="status">{copied ? ` ${contacto.copied}.` : "."}</span>
              </p>
              <p><Phrase of={contacto.made} /></p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
