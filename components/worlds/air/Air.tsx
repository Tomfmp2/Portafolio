"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent } from "react";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useLanguage } from "@/hooks/use-language";
import { useTravel } from "@/hooks/use-travel";
import { Balloons, type InflationReport } from "@/lib/air/balloons";
import { openPage } from "@/lib/calm";
import type { Colour } from "@/lib/air/renderer";
import { PACE, paceOf } from "@/lib/pace";
import { fill } from "@/lib/text";
import css from "./air.module.css";

const WEIGHT = "900";
const MAX_LETTERS = 14;
/** A finger that stays this long on a letter is holding it, not scrolling the page. */
const HOLD_MS = 170;
/** Widest row of the name, in em, set in two rows and in four. Measured so the first paint is already right. */
const NAME_FIT = { wide: 4.01, tall: 2.21 };
/** Pixels that are left between the text and the letters that fall on it. */
const ABOVE_TEXT = 10;
/** Screens of scroll in which the letters float away: the last one goes when nothing is left of the wall. */
const FLIGHT = { from: 0.3, to: PACE.aire.stays + PACE.ocap.opens };

const rgb = (hex: string): Colour => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as unknown as Colour;
const PAINTS = ["#c4122f", "#0f7a4f", "#1f45ff", "#ffb800", "#ff8fb8", "#f2f2f2"].map(rgb);
const INK = rgb("#141414");
const WALL = rgb("#ff5a1f");

/** Splits a text into words, and each word into the pieces a tall screen stacks. */
function toRows(text: string) {
  return text.trim().split(/\s+/).slice(0, 3).map((word) => {
    const letters = [...word];
    const pieces = letters.length <= 4 ? 1 : Math.ceil(letters.length / 3);
    const size = Math.ceil(letters.length / pieces);
    return Array.from({ length: pieces }, (_, i) => letters.slice(i * size, (i + 1) * size).join(""));
  });
}

function measure(rows: string[][], family: string) {
  const pen = document.createElement("canvas").getContext("2d");
  if (!pen) return NAME_FIT;
  pen.font = `${WEIGHT} 100px ${family}`;
  const width = (text: string) => pen.measureText(text).width / 100 - text.length * 0.02;
  return { wide: Math.max(...rows.map((row) => width(row.join("")))), tall: Math.max(...rows.flat().map(width)) };
}

export default function Air() {
  const { t } = useLanguage();
  const air = t.air;
  const still = useMedia(REDUCED_MOTION);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const title = useRef<HTMLSpanElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const toy = useRef<Balloons | null>(null);
  const touched = useRef(0);
  /** Whether the letters can be seen: somebody may open the page further down, before they exist. */
  const shown = useRef(true);
  const [inflated, setInflated] = useState(false);
  const [loose, setLoose] = useState(false);
  /** Whether the pointer is over a letter, and how many of the things that can be done with one are known. */
  const [over, setOver] = useState(true);
  const [learnt, setLearnt] = useState(0);
  const [draft, setDraft] = useState("");
  const [word, setWord] = useState<{ rows: string[][]; fit: typeof NAME_FIT } | null>(null);
  const [report, setReport] = useState<InflationReport | null>(null);
  const [guest, setGuest] = useState("");
  /** Counts the graphics contexts used so far: a new one is built from scratch when the old is lost. */
  const [take, setTake] = useState(0);

  const rows = (word?.rows ?? air.name).map((row) => row.map((piece) => piece.toUpperCase()));
  const fit = word?.fit ?? NAME_FIT;
  const text = rows.flat().join("");

  const letters = () => [...(title.current?.querySelectorAll<HTMLElement>("i") ?? [])];
  const write = useCallback((value: string) => {
    const next = toRows(value.toUpperCase().slice(0, MAX_LETTERS));
    if (!next[0]?.[0] || !title.current) return setWord(null);
    setWord({ rows: next, fit: measure(next, getComputedStyle(title.current).fontFamily) });
  }, []);

  useEffect(() => {
    const box = stage.current;
    const surface = canvas.current;
    const heading = title.current;
    const ground = foot.current;
    if (!box || !surface || !heading || !ground) return;
    let alive = true;
    let made: Balloons | null = null;
    const family = getComputedStyle(heading).fontFamily;
    const fitScreen = () => made?.resize(letters(), box.clientWidth, box.clientHeight, Math.min(2, devicePixelRatio), ground.offsetTop - ABOVE_TEXT);
    const lost = (event: Event) => {
      event.preventDefault();
      setInflated(false);
    };
    const restored = () => setTake((count) => count + 1);

    // Only the real family: its metric fallback points to a local font that may not exist.
    document.fonts.load(`${WEIGHT} 100px ${family.split(",")[0]}`).then(async () => {
      if (!alive) return;
      try {
        made = new Balloons(surface, { weight: WEIGHT, family, ink: INK, wall: WALL, paints: PAINTS, still, onReport: setReport });
      } catch {
        // No WebGL2: the printed name stays, which is a finished cover on its own.
        return openPage();
      }
      fitScreen();
      await made.write(letters());
      openPage();
      if (!alive) return;
      toy.current = made;
      made.show(shown.current);
      setInflated(true);
      const name = new URLSearchParams(location.search).get("para")?.trim().slice(0, MAX_LETTERS);
      if (name) setGuest(name);
    });
    const observer = new ResizeObserver(fitScreen);
    observer.observe(box);
    observer.observe(ground);
    surface.addEventListener("webglcontextlost", lost);
    surface.addEventListener("webglcontextrestored", restored);
    return () => {
      alive = false;
      observer.disconnect();
      surface.removeEventListener("webglcontextlost", lost);
      surface.removeEventListener("webglcontextrestored", restored);
      toy.current = null;
      made?.dispose();
    };
  }, [still, take]);

  // New letters are printed by React first, so the balloons read their place from the layout.
  useLayoutEffect(() => {
    void toy.current?.write(letters());
  }, [text, fit.wide]);

  // A link made for someone (?para=Name) greets them before introducing its author.
  useEffect(() => {
    if (!guest) return;
    const hello = setTimeout(() => write(guest), 1500);
    const back = setTimeout(() => setWord(null), 5200);
    return () => {
      clearTimeout(hello);
      clearTimeout(back);
    };
  }, [guest, write]);

  const last = useRef(0);
  useTravel(section, (screens, visible) => {
    const progress = Math.min(1, Math.max(0, (screens - FLIGHT.from) / (FLIGHT.to - FLIGHT.from)));
    shown.current = visible && progress < 1;
    toy.current?.show(shown.current);
    toy.current?.leave(progress);
    const jump = screens - last.current;
    last.current = screens;
    if (shown.current && Math.abs(jump) < 0.5) toy.current?.shake(0, -jump * 900);
  });

  // Phones that share their tilt without asking for permission let gravity follow the hand.
  useEffect(() => {
    if (!loose) return;
    const lean = ({ gamma, beta }: DeviceOrientationEvent) => {
      if (gamma === null || beta === null) return;
      toy.current?.tiltGravity(Math.sin((gamma * Math.PI) / 180), Math.max(0.15, Math.sin((beta * Math.PI) / 180)));
    };
    addEventListener("deviceorientation", lean);
    return () => removeEventListener("deviceorientation", lean);
  }, [loose]);

  // Once a letter is held, the finger moves the letter and not the page.
  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const keep = (event: TouchEvent) => {
      if (touched.current && performance.now() - touched.current > HOLD_MS && event.cancelable) event.preventDefault();
    };
    surface.addEventListener("touchmove", keep, { passive: false });
    return () => surface.removeEventListener("touchmove", keep);
  }, []);

  const at = (event: PointerEvent) => {
    const box = stage.current?.getBoundingClientRect();
    return [event.clientX - (box?.left ?? 0), event.clientY - (box?.top ?? 0)] as const;
  };
  const release = () => {
    touched.current = 0;
    const done = toy.current?.release();
    if (done === "dragged") setLearnt((known) => Math.max(known, 1));
    if (done === "pumped") setLearnt(air.hand.length);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    write(draft);
  };
  const reset = () => {
    setWord(null);
    setDraft("");
  };
  const toggleLoose = () => {
    if (toy.current) toy.current.loose = !loose;
    setLoose(!loose);
  };

  const size = { "--ancho": fit.wide, "--filas": rows.length, "--ancho-alto": fit.tall, "--filas-alto": rows.flat().length } as CSSProperties;

  return (
    <section ref={section} className={`mundo ${css.mundo}`} style={paceOf("aire")} data-mundo="aire" aria-labelledby="nombre">
      <span id="aire" className="ancla" />
      <div
        ref={stage}
        className={`escena ${css.escena}`}
        onPointerMove={(event) => {
          toy.current?.move(...at(event));
          if (event.pointerType === "mouse") setOver(toy.current?.over(...at(event)) ?? false);
        }}
        onPointerLeave={() => toy.current?.leavePointer()}
      >
        <h1 id="nombre" className={css.nombre} style={size} data-inflado={inflated || undefined}>
          <span className="solo-lector">Tomás Medina</span>
          <span ref={title} aria-hidden="true">
            {rows.map((row, r) => (
              <span key={r} className={css.fila}>
                {row.map((piece, p) => (
                  <span key={p} className={css.trozo}>
                    {[...piece].map((letter, i) => <i key={i}>{letter}</i>)}
                  </span>
                ))}
              </span>
            ))}
          </span>
        </h1>

        <canvas
          key={`${still}-${take}`}
          ref={canvas}
          className={css.lienzo}
          data-inflado={inflated || undefined}
          data-letra={over || undefined}
          data-mano={inflated && over && !still ? air.hand[learnt] : undefined}
          aria-hidden="true"
          onPointerDown={(event) => {
            if (!toy.current?.grab(...at(event))) return;
            touched.current = performance.now();
            if (event.pointerType === "mouse") event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerUp={release}
          onPointerCancel={release}
        />

        <div ref={foot} className={css.pie}>
          <p className={css.quien}>{guest && word ? fill(air.greeting, { name: guest }) : air.about}</p>
          <form className={css.bomba} onSubmit={submit}>
            <label htmlFor="palabra">{air.label}</label>
            <div>
              <input id="palabra" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={air.placeholder} maxLength={MAX_LETTERS} autoComplete="off" spellCheck={false} enterKeyHint="go" />
              <button type="submit">{air.submit}</button>
            </div>
          </form>
          <div className={css.ficha}>
            {report && <p>{fill(air.report, { letters: report.letters, ms: Math.round(report.milliseconds) })}</p>}
            {inflated && !still && <button type="button" aria-pressed={loose} onClick={toggleLoose}>{loose ? air.tidy : air.loose}</button>}
            {word && <button type="button" onClick={reset}>{air.reset}</button>}
          </div>
        </div>
      </div>
    </section>
  );
}
