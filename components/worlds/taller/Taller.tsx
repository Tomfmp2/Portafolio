"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from "react";
import { Barlow_Condensed } from "next/font/google";
import { useContextRestarts } from "@/hooks/use-context-restarts";
import { useLanguage } from "@/hooks/use-language";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useNear } from "@/hooks/use-near";
import { useTravel } from "@/hooks/use-travel";
import { content, links } from "@/lib/content";
import { everyFrame } from "@/lib/frames";
import { PACE, paceOf } from "@/lib/pace";
import { TOTAL } from "@/lib/taller/invoice";
import { Plate, type Box } from "@/lib/taller/plate";
import { PLACES, Press } from "@/lib/taller/press";
import { fill } from "@/lib/text";
import css from "./taller.module.css";

// Drawn after the car plates and the road signs of California.
const barlow = Barlow_Condensed({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-barlow", preload: false });

const MAX_PIXELS = 2_800_000;
const FIRST_PLATE = "TOM027";
/** The digits come already stamped: they are the ones where the drums of the last world stop. */
const DIGITS_FROM = 3;
/** Screens after which the order goes on to each of its next states. */
const STATES_AT = [1.9, 2.4, 2.9, 3.4, 3.9, 4.4];
/** Part of its entrance after which the plate is almost in its place, and the letters fall. */
const IN_PLACE = 0.73;
/** Everything that can be stamped under the letters, in both languages. */
const LINES = [...new Set(Object.values(content).flatMap(({ taller }) => taller.steps.map(({ line }) => line)))];
/** On a touch screen, what the line does is said over its top edge, in parts of its height, so that it can still be read. */
const ABOVE_LINE = -0.16;
/** How far the lamps swing with the pointer, and with the scroll where there is none. */
const SWING = { x: 0.8, y: 0.5, scroll: 0.45 };
/** From there on the plate belongs to the next world, and it is not drawn again. */
const END = PACE.taller.stays;

const normalise = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, PLACES);
const spaced = (plate: string) => plate.replace(/^([A-Z]{3})(?=.)/, "$1\u00a0");

export default function Taller() {
  const { t: { taller }, lang } = useLanguage();
  const still = useMedia(REDUCED_MOTION);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const places = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLButtonElement>(null);
  const bolts = useRef<HTMLDivElement>(null);
  const near = useNear(section);
  const restarts = useContextRestarts(canvas);

  const [flat, setFlat] = useState(false);
  const [painted, setPainted] = useState(false);
  const [plate, setPlate] = useState(FIRST_PLATE);
  /** Place where the next letter goes, while the visitor is writing. */
  const [caret, setCaret] = useState(-1);
  const [step, setStep] = useState(0);
  /** What the visitor has already done here. */
  const [known, setKnown] = useState({ plate: false, line: false });

  const [press] = useState(() => new Press());
  /** What the drawing loop reads: it lives outside React because it changes on every frame. */
  const scene = useRef({ visible: false, arrived: false, stale: true, scrolled: 0, swing: 0, aim: { x: 0, y: 0 }, tilt: { x: 0, y: 0 } });

  useEffect(() => {
    press.ask(plate, taller.steps[step].line);
  }, [press, plate, taller, step]);

  useTravel(section, (screens, visible) => {
    const state = scene.current;
    state.visible = visible;
    const timeline = !still && CSS.supports("animation-timeline: view()");
    if (visible && (!timeline || screens > PACE.taller.opens * IN_PLACE)) state.arrived = true;
    if (!timeline) return;
    state.swing = Math.sin(Math.min(screens, END) * 2.4) * SWING.scroll;
    const reached = STATES_AT.filter((at) => screens >= at).length;
    if (reached === state.scrolled) return;
    state.scrolled = reached;
    setStep(reached);
  });

  useEffect(() => {
    const el = canvas.current;
    const box = stage.current;
    if (!near || !el || !box) return;
    const family = getComputedStyle(box).getPropertyValue("--font-barlow").split(",")[0];
    let metal: Plate | null = null;
    let stop = () => {};
    let last = 0;
    let cancelled = false;

    const place = () => {
      const { clientWidth: width, clientHeight: height } = box;
      const inside = (part: Element): Box => {
        const { offsetLeft, offsetTop, offsetWidth, offsetHeight, offsetParent } = part as HTMLElement;
        const parent = offsetParent === box || !offsetParent ? { x: 0, y: 0 } : { x: (offsetParent as HTMLElement).offsetLeft, y: (offsetParent as HTMLElement).offsetTop };
        return { x: parent.x + offsetLeft + offsetWidth / 2, y: parent.y + offsetTop + offsetHeight / 2, width: offsetWidth, height: offsetHeight };
      };
      metal?.arrange({
        width,
        height,
        ratio: Math.min(devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height))),
        places: Array.from(places.current!.children, inside),
        line: inside(line.current!),
        bolts: Array.from(bolts.current!.children, inside),
      });
      scene.current.stale = true;
    };

    const draw = (now: number) => {
      const seconds = Math.min(0.05, (now - last) / 1000);
      last = now;
      const state = scene.current;
      if (!metal?.ready || (!state.visible && !state.stale)) return;
      const { tilt, aim } = state;
      const away = { x: aim.x + state.swing - tilt.x, y: aim.y - tilt.y };
      const swinging = !still && Math.hypot(away.x, away.y) > 1e-3;
      if (!state.arrived && !still && press.print(DIGITS_FROM, metal.has)) state.stale = true;
      const stamping = state.arrived && !press.still;
      if (!swinging && !stamping && !state.stale) return;
      if (swinging) {
        const reach = 1 - Math.exp(-7 * seconds);
        tilt.x += away.x * reach;
        tilt.y += away.y * reach;
      }
      if (stamping && still) press.settle(metal.has);
      else if (stamping) press.advance(seconds, metal.has);
      if (!metal.draw(press, tilt)) return;
      state.stale = false;
      setPainted(true);
    };

    const watcher = new ResizeObserver(place);
    Promise.all(["600", "700"].map((weight) => document.fonts.load(`${weight} 100px ${family}`, "TOM027Ó"))).catch(() => undefined).then(() => {
      if (cancelled) return;
      metal = Plate.create(el, family, LINES, press.marks);
      if (!metal) return setFlat(true);
      metal.onCut = (mark) => { scene.current.stale ||= press.marks.includes(mark); };
      // The letters change when the bars of a phone come and go.
      for (const part of [box, places.current!, line.current!]) watcher.observe(part);
      stop = everyFrame(draw, () => setFlat(true));
    });
    return () => {
      cancelled = true;
      metal?.dispose();
      watcher.disconnect();
      stop();
    };
  }, [near, press, restarts, still]);

  const lean = ({ pointerType, clientX, clientY }: PointerEvent) => {
    if (still || pointerType !== "mouse") return;
    scene.current.aim = { x: (clientX / innerWidth - 0.5) * SWING.x, y: (clientY / innerHeight - 0.5) * SWING.y };
  };

  /** The field starts empty, but the plate keeps its letters until the first new one falls. */
  const start = (input: HTMLInputElement) => {
    input.value = "";
    setCaret(0);
  };
  const write = ({ currentTarget: input }: FormEvent<HTMLInputElement>) => {
    const written = normalise(input.value);
    if (written.length === PLACES) input.value = written;
    setPlate(written);
    setCaret(written.length);
    setKnown((before) => ({ ...before, plate: true }));
    // With the plate complete, the keyboard of a phone would only cover it.
    if (written.length === PLACES && matchMedia("(pointer: coarse)").matches) input.blur();
  };
  const leave = (input: HTMLInputElement) => {
    const kept = normalise(input.value) || plate || FIRST_PLATE;
    input.value = kept;
    setPlate(kept);
    setCaret(-1);
  };
  const finish = ({ key, currentTarget }: KeyboardEvent<HTMLInputElement>) => {
    if (key === "Enter" || key === "Escape") currentTarget.blur();
  };

  const { steps } = taller;
  const advance = () => {
    setStep((step + 1) % steps.length);
    setKnown((before) => ({ ...before, line: true }));
  };
  const total = new Intl.NumberFormat(lang === "es" ? "es-CO" : "en", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(TOTAL);

  return (
    <section ref={section} className={`mundo ${css.mundo} ${barlow.variable}`} style={paceOf("taller")} data-mundo="taller" aria-labelledby="taller-titulo" onPointerMove={lean}>
      <span id="taller" className="ancla" />
      <div ref={stage} className={`escena ${css.escena}`}>
        <div className={css.placa} data-placa={plate}>
          <canvas ref={canvas} aria-hidden="true" hidden={flat} data-lista={(painted && !flat) || undefined} />
          <h2 id="taller-titulo" className="solo-lector">{taller.title}</h2>
          <div ref={bolts} className={css.tornillos} aria-hidden="true"><span /><span /></div>

          <label className={css.invita} htmlFor="taller-placa">{taller.plate}</label>
          <div className={css.letras} data-escribe={caret >= 0 || undefined}>
            <div ref={places} className={css.puestos} data-puestos aria-hidden="true">
              {Array.from({ length: PLACES }, (_, i) => <span key={i} data-sigue={i === caret || undefined}><i>{plate[i]}</i></span>)}
            </div>
            <input
              id="taller-placa"
              type="text"
              defaultValue={FIRST_PLATE}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              data-mano={known.plate ? undefined : taller.plate}
              data-mano-alto="no"
              onFocus={(event) => start(event.currentTarget)}
              onInput={write}
              onKeyDown={finish}
              onBlur={(event) => leave(event.currentTarget)}
            />
          </div>

          <button ref={line} type="button" className={css.renglon} aria-label={taller.next} data-mano={known.line ? undefined : taller.next} data-mano-alto={ABOVE_LINE} onClick={advance}>
            <span>{steps[step].line}</span>
          </button>
          <p className={css.frase} aria-live="polite">
            <span className="solo-lector">{steps[step].line}. </span>
            {fill(steps[step].says, { plate: spaced(plate || FIRST_PLATE), total })}{" "}
            <a href={links.taller} target="_blank" rel="noreferrer">{taller.code}</a>
          </p>
        </div>
      </div>
    </section>
  );
}
