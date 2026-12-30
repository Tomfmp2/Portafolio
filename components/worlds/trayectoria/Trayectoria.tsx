"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Overpass } from "next/font/google";
import Phrase from "@/components/shell/Phrase";
import { useContextRestarts } from "@/hooks/use-context-restarts";
import { useDarkWorld } from "@/hooks/use-header";
import { useLanguage } from "@/hooks/use-language";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useNear } from "@/hooks/use-near";
import { useTravel } from "@/hooks/use-travel";
import { opened } from "@/lib/calm";
import { downloadAhead } from "@/lib/download";
import { everyFrame } from "@/lib/frames";
import { PACE, paceOf } from "@/lib/pace";
import { screenOf } from "@/lib/screen";
import { Steady } from "@/lib/steady";
import { DAWN, Drive, TOWARDS_SUN, closestStop, gapAt, screensOf } from "@/lib/trayectoria/drive";
import { FILES } from "@/lib/trayectoria/files";
import { Road } from "@/lib/trayectoria/road";
import { STOPS, bendAt, headingAt, lengthFor, marksFrom } from "@/lib/trayectoria/route";
import { Springs } from "@/lib/trayectoria/springs";
import type { Stage } from "@/lib/trayectoria/vehicle";
import { CAR, approach, departure, driverView, plateFor, plateMoved } from "@/lib/trayectoria/view";
import css from "./trayectoria.module.css";

// A descendant of Highway Gothic, the letters of the road signs of half the world.
const overpass = Overpass({ subsets: ["latin"], variable: "--font-overpass", preload: false });

const MAX_PIXELS = 1_900_000;
/** Screens that the start takes. */
const START = PACE.trayectoria.opens;
/** How far to the sides the pointer steers, in metres. */
const STEER = 0.9;
/** Part of the start in which the plate stops being the real one. */
const HANDOVER = [0.86, 0.96];
/** Part of the start from which the springs move the car: until then, its plate is the one of the last world. */
const FREED = 0.3;
/** Milliseconds that the exhaust goes on smoking after the last thing that the visitor did, and between two drawings meanwhile. */
const IDLE = { lasts: 25_000, every: 32 };
/** Part of the height of what is always in sight at which the road has nothing written on it. */
const EMPTY_ROAD = 0.91;
/** How fast the driver gets used to the bars of a phone, per second. */
const SETTLE = 9;
/** Part of the way to the sun after which the sky is so light that the header has to be dark. */
const DAZZLED = 0.21;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export default function Trayectoria() {
  const { t: { trayectoria, taller } } = useLanguage();
  const still = useMedia(REDUCED_MOTION);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const near = useNear(section);
  const restarts = useContextRestarts(canvas);

  const [flat, setFlat] = useState(false);
  const [painted, setPainted] = useState(false);
  const [stop, setStop] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [dazzled, setDazzled] = useState(false);
  const [tried, setTried] = useState(false);

  const [drive] = useState(() => new Drive());
  const [springs] = useState(() => new Springs());
  const [steady] = useState(() => new Steady());
  /** What the drawing loop reads: it lives outside React because it changes on every frame. */
  const scene = useRef({ visible: false, stale: true, start: 0, awake: 0 });
  /** The plate gets here once the order of the last world has been through all its states. */
  const finished = taller.steps[taller.steps.length - 1].line;
  useDarkWorld("trayectoria", !dazzled);
  // The plate of the last world goes away before its turn is over.
  useDarkWorld("taller", leaving);

  useTravel(section, (screens, visible) => {
    const state = scene.current;
    state.visible = visible;
    state.start = !still && CSS.supports("animation-timeline: view()") ? START : 0;
    const driven = screens - state.start;
    drive.wanted.screens = still ? closestStop(driven) : driven;
    // Whoever goes back in one go finds the plate of the last world in its place, and not on its way from the car.
    if (state.start && screens < 0 && drive.screens > -state.start) {
      drive.settle();
      state.stale = true;
    }
    setLeaving(painted && state.start > 0 && screens > state.start * 0.13);
    setArrived(driven > -0.1);
    setDazzled(driven > DAWN.to + TOWARDS_SUN * DAZZLED);
    if (flat || !painted || still) setStop(STOPS.findIndex((_, i) => screensOf(i) === closestStop(driven)));
  });

  // They weigh more than all the rest, so they are on their way long before anybody gets here.
  useEffect(() => {
    void opened.then(() => downloadAhead(Object.values(FILES)));
  }, []);

  useEffect(() => {
    const el = canvas.current;
    const box = stage.current;
    const world = section.current;
    if (!near || !el || !box || !world) return;
    const family = getComputedStyle(box).getPropertyValue("--font-overpass").split(",")[0];
    // The world before this one is a plate that fills the screen: here it turns out to be on a car.
    const before = world.previousElementSibling?.querySelector<HTMLElement>(".escena > :first-child");
    let road: Road | null = null;
    let stop = () => {};
    let last = 0;
    let drawn = 0;
    let cancelled = false;
    let size: Stage | null = null;
    let clear = 0;
    let first = true;
    let stamped = "";

    const place = () => {
      const { clientWidth: width, clientHeight: height } = box;
      size = { width, height, ratio: Math.min(devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height))) };
      clear ||= screenOf(world).clear;
      scene.current.stale = true;
    };

    const draw = (now: number) => {
      const seconds = Math.min(0.05, (now - last) / 1000);
      last = now;
      const state = scene.current;
      if (!road?.ready || !size || (!state.visible && !state.stale)) return;
      const { width, height } = size;
      const covered = clear - screenOf(world).clear;
      clear -= still || Math.abs(covered) < 0.5 ? covered : covered * (1 - Math.exp(-seconds * SETTLE));
      const driver = driverView(width, clear);
      if (first || still) {
        drive.settle();
        springs.settle();
      }
      const moving = !still && drive.advance(seconds, driver.near);
      const travelled = drive.metres(driver.near);
      const bend = bendAt(travelled, driver.near);
      const riding = !still && springs.ride(seconds, { advanced: drive.advanced, travelled, bend, near: driver.near });
      const busy = moving || riding || covered !== 0;
      if (busy) {
        state.awake = now;
        // Frames only follow each other while there is something to draw in all of them.
        if (now - drawn < 200) steady.frame(now - drawn);
      }
      const idle = !still && now - state.awake < IDLE.lasts && now - drawn > IDLE.every;
      if (!busy && !idle && !state.stale) return;
      first = false;
      state.stale = false;
      drawn = now;

      const plate = plateFor(width, height, clear);
      const letters = before?.dataset.placa ?? "";
      const sign = `${letters} ${width} ${height}`;
      if (sign !== stamped) {
        stamped = sign;
        road.stamp({ letters, line: finished, rows: plate.rows, ratio: plate.x / plate.y, family: lettering });
      }
      const t = state.start ? clamp(1 + drive.screens / state.start) : 1;
      const { ahead, plate: cut, ...seat } = departure(t, width, height, driver, plate, gapAt(drive.screens) * driver.near);
      const view = approach(drive.approach, width, height, seat);
      const aside = drive.aside * t;
      const posture = springs.posture(clamp((t - FREED) / (1 - FREED)));
      road.draw(busy ? { ...size, ratio: size.ratio * steady.share } : size, marksFrom(driver.near), {
        view, bend, aside, travelled, posture,
        ahead: ahead + view.gone,
        heading: headingAt(travelled, driver.near),
        advance: drive.advanced,
        high: drive.high,
        dawn: drive.dawn,
        brake: drive.brake,
        pace: springs.pace,
        time: now / 1000,
        plate: { x: plate.x, y: cut.half, round: clamp(t * 12), real: 1 - clamp((t - HANDOVER[0]) / (HANDOVER[1] - HANDOVER[0])) },
      });
      if (before) {
        const moved = plateMoved(posture);
        const away = ahead + moved.z;
        const x = width / 2 + ((bend * away * away - aside + moved.x) * view.focal) / away;
        const y = view.horizon + ((view.eyes - CAR.plateAt - moved.y + cut.lowered) * view.focal) / away;
        const scale = (plate.x * 2 * view.focal) / away / width;
        before.style.transform = t > 0 && t < 1 ? `translate(${x}px, ${y}px) rotate(${-moved.turned}rad) scale(${scale}) translate(-50%, -50%)` : "";
      }
      setPainted(true);
      setStop(drive.stop);
    };

    const watcher = new ResizeObserver(place);
    // It is placed by its corner, the one from which the road measures.
    if (before) before.style.transformOrigin = "0 0";
    const lettering = before ? getComputedStyle(before).fontFamily : family;
    const fonts = [`800 100px ${family}`, `700 100px ${lettering}`, `600 100px ${lettering}`];
    Promise.all(fonts.map((font) => document.fonts.load(font, "TOM027"))).catch(() => undefined).then(() => {
      if (cancelled) return;
      road = Road.create(el, family, marksFrom(1).map(({ word }) => word), lengthFor(driverView(box.clientWidth, screenOf(world).clear).near));
      if (!road) return setFlat(true);
      road.onPainted = () => { scene.current.stale = true; };
      watcher.observe(box);
      stop = everyFrame(draw, () => setFlat(true));
    });
    return () => {
      cancelled = true;
      road?.dispose();
      watcher.disconnect();
      stop();
      if (before) before.style.transform = before.style.transformOrigin = "";
    };
  }, [near, drive, springs, steady, restarts, still, finished]);

  const steer = ({ pointerType, clientX }: PointerEvent) => {
    scene.current.awake = performance.now();
    if (still || pointerType !== "mouse") return;
    drive.wanted.aside = (clientX / innerWidth - 0.5) * STEER;
  };

  const lights = (on: boolean) => {
    drive.wanted.high = on;
    if (still) scene.current.stale = true;
    if (on) setTried(true);
  };
  const hold = (event: KeyboardEvent) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    lights(event.type === "keydown");
  };

  return (
    <section ref={section} className={`mundo ${css.mundo} ${overpass.variable}`} style={paceOf("trayectoria")} data-mundo="trayectoria" aria-labelledby="trayectoria-titulo" onPointerMove={steer}>
      <span id="trayectoria" className="ancla" />
      <div ref={stage} className={`escena ${css.escena}`}>
        <div className={css.noche} data-lista={(painted && !flat) || undefined}>
          <canvas ref={canvas} aria-hidden="true" hidden={flat} />
          {stop >= 0 && <p className={css.plano} aria-hidden="true">{[STOPS[stop].year, STOPS[stop].name].map((word) => <span key={word} style={{ "--letras": word.length } as CSSProperties}>{word}</span>)}</p>}
          <h2 id="trayectoria-titulo" className="solo-lector">{trayectoria.title}</h2>
          <button
            type="button"
            className={css.luces}
            aria-label={trayectoria.lights}
            data-mano={tried || !painted || flat || !arrived ? undefined : trayectoria.lights}
            data-mano-alto={EMPTY_ROAD}
            onPointerDown={() => lights(true)}
            onPointerUp={() => lights(false)}
            onPointerLeave={() => lights(false)}
            onPointerCancel={() => lights(false)}
            onContextMenu={(event) => event.preventDefault()}
            onKeyDown={hold}
            onKeyUp={hold}
            onBlur={() => lights(false)}
          />
          <ol className={css.paradas}>
            {trayectoria.stops.map((says, i) => (
              <li key={STOPS[i].name} data-aqui={(arrived && i === stop) || undefined} data-descanso={screensOf(i)}>
                <span className="solo-lector">{STOPS[i].year}, {STOPS[i].name}. </span>
                <Phrase of={says} />
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
