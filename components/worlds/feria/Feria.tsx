"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useContextRestarts } from "@/hooks/use-context-restarts";
import { useDarkWorld } from "@/hooks/use-header";
import { useLanguage } from "@/hooks/use-language";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useNear } from "@/hooks/use-near";
import { useTravel } from "@/hooks/use-travel";
import { Concrete } from "@/lib/concrete";
import { links } from "@/lib/content";
import { orderOf, type Box, type Picture, type Stage } from "@/lib/feria/pictures";
import { Room } from "@/lib/feria/room";
import { CUES, Show } from "@/lib/feria/show";
import { Solver } from "@/lib/feria/solver";
import { everyFrame } from "@/lib/frames";
import { ORB, orbRadius } from "@/lib/ocap/evening";
import { PACE, paceOf } from "@/lib/pace";
import { screenOf, seenIn, settle } from "@/lib/screen";
import { Steady } from "@/lib/steady";
import { fill } from "@/lib/text";
import { anybody } from "../fonts";
import css from "./feria.module.css";

/** The same as in the last world: with other pixels it would not be the same wall. */
const MAX_PIXELS = 1_800_000;
const MIN_RATIO = 1.2;
/** And on the ones of a phone, more than this cannot be told apart. */
const MAX_RATIO = 2;
/** Radians that the cloud turns when it is dragged from side to side of the stage, and most that it leans. */
const TURN = 3.4;
const TILT = 0.5;
/** Radians per second that an arrow key gives to the cloud, and those of the push that shows that it can be turned. */
const KEY_PUSH = 5;
const GREETING = { push: 2.4, after: 1500 };
const KEYS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
/** Pixels that a finger may move and still be a tap. */
const TAP = 9;
/** The answer that the next world opens with. */
const FIRST_ANSWER = [2, 0, 0];
const LETTERS = ["FERIA", "MÁGICA"];

/** Screens in which there is something to say about each scene. */
const SAID = [
  { act: "title", from: PACE.feria.opens - 0.16, to: CUES.ride.from + 0.1 },
  { act: "ride", from: CUES.ride.to - 0.12, to: CUES.sky.from + 0.1 },
  { act: "sky", from: CUES.sky.to - 0.1, to: CUES.raffle.from + 0.1 },
  { act: "raffle", from: CUES.raffle.to - 0.12, to: CUES.answer.from + 0.06 },
] as const;
type Said = (typeof SAID)[number]["act"];
/** Screens after the start of this world at which the raffle can be drawn. */
const RAFFLE = CUES.raffle.to + 0.25 - PACE.feria.opens;
/** What there is to do in these scenes is done on the canvas. */
const PLAYED: Said[] = ["title", "sky"];
/** Under this, a wall is so dark that what is written on it has to be white. */
const DARK_WALL = 0.25;
/** Over this, all the lamps are lit. */
const LIT_WALL = 0.98;
/** Part of its button that a lamp takes up. */
const BULB = 0.39;
const ALL_LIT = [false, false, false];
/** Part of the height of the stage at which the cloud is. */
const CLOUD_AT = 0.26;

const draw3 = () => Array.from({ length: 3 }, () => Math.floor(Math.random() * 10));

/** Where the lamps hang, in half heights of the stage from its middle, and how big they are. */
function lampsIn(box: HTMLElement, buttons: HTMLElement) {
  const stage = box.getBoundingClientRect(), half = stage.height / 2;
  const places = Array.from(buttons.children, (button) => button.getBoundingClientRect());
  return {
    spots: places.map(({ left, top, width, height }) => ({ x: (left + width / 2 - stage.left - stage.width / 2) / half, y: 1 - (top + height / 2 - stage.top) / half })),
    size: (places[0].width * BULB) / half,
  };
}

/** Where the next world is going to write its first answer when nothing covers the stage, in half heights of it. */
function answerBox(next: Element | null | undefined, width: number, { whole, clear }: ReturnType<typeof screenOf>): Box | null {
  const place = next?.querySelector<HTMLElement>("[data-cifras]");
  if (!place?.offsetWidth) return null;
  settle(place);
  const { offsetLeft: left, offsetTop: top, offsetWidth, offsetHeight } = place;
  const half = whole / 2, halfClear = clear / 2;
  return { left: (left - width / 2) / half, top: top / halfClear - 1, width: offsetWidth / half, height: offsetHeight / halfClear };
}

export default function Feria() {
  const { t: { feria } } = useLanguage();
  const still = useMedia(REDUCED_MOTION);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const lamps = useRef<HTMLDivElement>(null);
  const near = useNear(section);
  const restarts = useContextRestarts(canvas);

  const [flat, setFlat] = useState(false);
  /** Where the scroll moves nothing, the first scene has to say what the others do. */
  const [whole, setWhole] = useState(false);
  const [lit, setLit] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [night, setNight] = useState(true);
  const [turned, setTurned] = useState(false);
  const [launched, setLaunched] = useState(false);
  /** Which lamps the visitor has switched off, and whether they know that it can be done. */
  const [off, setOff] = useState(ALL_LIT);
  const [switched, setSwitched] = useState(false);
  const [number, setNumber] = useState("");
  /** Until there is light in the room, or if there never is, its name is printed. */
  const plain = flat || !lit;
  useDarkWorld("feria", night && !plain);

  /** What the drawing loop reads: it lives outside React because it changes on every frame. */
  const scene = useRef({ show: null as Show | null, screens: 0, visible: false, off, redraw: null as ((digits: number[]) => void) | null, held: null as { x: number; y: number; yaw: number; moved: boolean } | null });

  useEffect(() => {
    scene.current.off = off;
  }, [off]);

  useTravel(section, (screens, visible) => {
    const timeline = !still && CSS.supports("animation-timeline: view()");
    const at = timeline ? screens : PACE.feria.opens + 0.3;
    scene.current.screens = at;
    scene.current.visible = visible;
    setWhole(!timeline);
    const act = SAID.find(({ from, to }) => at > from && at < to)?.act ?? null;
    if (act === said) return;
    setSaid(act);
    // The next drawing needs all of them.
    setOff(ALL_LIT);
  });

  useEffect(() => {
    const el = canvas.current;
    const box = stage.current;
    const text = foot.current;
    const world = section.current;
    if (!near || !el || !box || !text || !world || !lamps.current) return;
    const buttons = lamps.current;
    const gl = el.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
    if (!gl || !Concrete.possible(gl)) return setFlat(true);
    const { current: state } = scene;
    const wall = new Concrete(gl);
    const room = new Room(gl);
    const show = state.show = new Show();
    const solver = new Solver();
    const steady = new Steady();
    let stop = () => {};
    let last = 0;
    let order = 0;
    let cancelled = false;
    let arrived = 0;
    let set: Stage = { aspect: 1, floor: 0, family: "" };
    /** Where the text begins when nothing covers the stage. */
    let ground = 1;
    let digits = draw3();

    const learn = async (picture: Picture, dealt = false) => {
      const own = order;
      const task = orderOf(picture, set, 1 + Math.floor(Math.random() * 1e6));
      const cloud = await solver.solve(task);
      if (cancelled || own !== order) return;
      show.learn(picture.act, cloud, task.width, task.height, dealt ? performance.now() : undefined);
    };

    const build = async () => {
      const own = ++order;
      const { clientWidth: width, clientHeight: height } = box;
      const ratio = Math.min(Math.max(devicePixelRatio, MIN_RATIO), MAX_RATIO, Math.sqrt(MAX_PIXELS / (width * height)));
      const aspect = width / height;
      const screen = screenOf(world), seen = seenIn(world);
      settle(text);
      ground = text.offsetTop + screen.whole - screen.clear;
      set = { aspect, floor: (ground / height) * 2 - 1.07, family: getComputedStyle(box).getPropertyValue("--font-anybody").split(",")[0] };
      wall.cast({ width: Math.round(width * ratio), height: Math.round(height * ratio) }, seen);
      show.fit(set, seen, { y: 1 - ORB.y * 2, radius: orbRadius(aspect) * 2 }, lampsIn(box, buttons));
      const answer = answerBox(world.nextElementSibling, width, screen);
      const pictures: Picture[] = [{ act: "title" }, { act: "ride" }, { act: "raffle", digits }];
      if (answer) pictures.push({ act: "answer", digits: FIRST_ANSWER, box: answer });
      // One at a time: painting them all at once would hold up the scroll.
      for (const picture of pictures) if (own === order) await learn(picture);
    };

    state.redraw = (next) => {
      digits = next;
      show.ask();
      void learn({ act: "raffle", digits }, true);
    };

    const draw = (now: number) => {
      const ms = now - last;
      last = now;
      const cast = wall.advance();
      if (!room.ready || !cast || !show.has("title") || !state.visible) return;
      // It shows by itself that it can be turned, once, when the name has been read.
      if (!arrived && show.lamps.bright > LIT_WALL && state.screens < CUES.ride.from) arrived = now;
      if (arrived > 0 && now - arrived > GREETING.after) {
        arrived = -1;
        if (!still && !state.held && show.lamps.bright > LIT_WALL) show.push(GREETING.push);
      }
      show.lamps.off = state.off;
      const up = ground - text.offsetTop;
      show.press(1 - up / ground, 1 - up / box.clientHeight);
      if (!show.advance(state.screens, now, Math.min(0.05, ms / 1000), still)) return;
      steady.frame(ms);
      room.draw(wall, show.bodies, show.count, show.lamps.lights, show.eye, show.sparks, steady.share);
      setLit(true);
      setNight(show.lamps.bright < DARK_WALL);
    };

    const watcher = new ResizeObserver(() => void build());
    const family = getComputedStyle(box).getPropertyValue("--font-anybody").split(",")[0];
    document.fonts.load(`900 100px ${family}`, LETTERS.join("")).catch(() => undefined).then(() => {
      if (cancelled) return;
      watcher.observe(box);
      // The drawings end where the text begins, and that depends on the language.
      watcher.observe(text);
      stop = everyFrame(draw, () => setFlat(true));
    });
    return () => {
      cancelled = true;
      state.show = null;
      state.redraw = null;
      solver.dispose();
      watcher.disconnect();
      stop();
    };
  }, [near, still, restarts]);

  const raffle = useCallback(() => {
    if (scene.current.show?.dealing) return;
    const next = draw3();
    setOff(ALL_LIT);
    scene.current.redraw?.(next);
    setNumber(next.join(""));
  }, []);

  const toggle = (lamp: number) => {
    setOff(off.map((was, i) => was !== (i === lamp)));
    setSwitched(true);
  };

  const inside = (event: PointerEvent) => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top, width, height };
  };
  const launch = ({ x, y, width, height }: ReturnType<typeof inside>) => {
    scene.current.show?.sky.aim((x * 2 - width) / height, Math.min(0.78, Math.max(-0.35, 1 - (y / height) * 2)));
    setLaunched(true);
  };
  const press = (event: PointerEvent) => {
    const { show } = scene.current;
    if (!show) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const { x, y } = inside(event);
    scene.current.held = { x, y, yaw: show.yaw, moved: false };
  };
  const move = (event: PointerEvent) => {
    const { show, held } = scene.current;
    if (!show) return;
    const at = inside(event);
    if (event.pointerType === "mouse" && !still) show.pointer = { x: (at.x / at.width) * 2 - 1, y: 1 - (at.y / at.height) * 2 };
    if (!held) return;
    held.moved ||= Math.hypot(at.x - held.x, at.y - held.y) > TAP;
    if (!held.moved || said === "sky") return;
    show.hand = { yaw: held.yaw + ((at.x - held.x) / at.width) * TURN, pitch: Math.max(-TILT, Math.min(TILT, ((at.y - held.y) / at.height) * TILT * 2)) };
  };
  const release = (event: PointerEvent) => {
    const { show, held } = scene.current;
    scene.current.held = null;
    if (!show || !held) return;
    show.hand = null;
    if (said === "sky") return launch(inside(event));
    // A click is a push from that side.
    if (!held.moved && !still) show.push(held.x < event.currentTarget.clientWidth / 2 ? KEY_PUSH : -KEY_PUSH);
    setTurned(true);
  };
  const drop = () => {
    scene.current.held = null;
    if (scene.current.show) scene.current.show.hand = null;
  };
  const push = (event: KeyboardEvent) => {
    const way = KEYS[event.key];
    const { show } = scene.current;
    if (!show) return;
    if (said === "sky" && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      show.sky.aim((Math.random() - 0.5) * 1.2, 0.2 + Math.random() * 0.4);
    } else if (way) {
      event.preventDefault();
      setTurned(true);
      show.push(way * KEY_PUSH);
    }
  };

  const hint = said === "sky" ? !launched && feria.hand.sky : (said === "title" || said === "ride") && !turned && !still && feria.hand.cloud;
  const drawn = number && fill(feria.drawn, { number });
  return (
    <section ref={section} className={`mundo ${anybody.variable}`} style={paceOf("feria")} data-mundo="feria" aria-labelledby="feria-titulo">
      <span id="feria" className="ancla" />
      <div ref={stage} className={`escena ${css.escena}`} data-noche={(night && !plain) || undefined} data-plana={plain || undefined}>
        <div className={css.sala}>
          <canvas ref={canvas} aria-hidden="true" hidden={flat} data-lista={!plain || undefined} />
          <h2 id="feria-titulo" className="solo-lector">{feria.title}</h2>
          <p className={css.plano} aria-hidden="true">
            {LETTERS.map((row) => <span key={row}>{Array.from(row, (letter, i) => <span key={i}>{letter}</span>)}</span>)}
          </p>
          <button
            type="button"
            className={css.nube}
            aria-label={said === "sky" ? feria.launch : feria.turn}
            data-mano={(!plain && hint) || ""}
            data-mano-alto={CLOUD_AT}
            hidden={flat}
            onPointerDown={press}
            onPointerMove={move}
            onPointerUp={release}
            onPointerCancel={drop}
            onKeyDown={push}
          />

          <div ref={lamps} className={css.lamparas} data-dicho={(said && said !== "sky") || undefined}>
            {!flat && feria.lamps.map((name, i) => (
              <button key={name} type="button" aria-label={name} aria-pressed={!off[i]} onClick={() => toggle(i)} data-mano={switched || plain ? "" : feria.hand.lamp} />
            ))}
          </div>

          <div ref={foot} className={css.pie}>
            {SAID.map(({ act }) => (
              <div key={act} data-dicho={said === act || undefined}>
                <p>{flat && act === "raffle" && drawn ? drawn : feria.says[act].did}</p>
                {whole && act === "title" && <p>{SAID.slice(1).map((later) => feria.says[later.act].did).join(" ")}</p>}
                {!(flat && PLAYED.includes(act)) && <p>{feria.says[act].play}</p>}
              </div>
            ))}
          </div>
          <div className={css.accion}>
            <a href={links.feria} target="_blank" rel="noreferrer" data-dicho={(said && said !== "raffle") || undefined}>{feria.visit}</a>
            <button type="button" onClick={raffle} data-dicho={said === "raffle" || undefined} data-descanso={RAFFLE}>{feria.draw}</button>
          </div>
          <p className="solo-lector" role="status">{drawn}</p>
        </div>
      </div>
    </section>
  );
}
