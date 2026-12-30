"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { IBM_Plex_Sans } from "next/font/google";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useContextRestarts } from "@/hooks/use-context-restarts";
import { useDarkWorld } from "@/hooks/use-header";
import { useLanguage } from "@/hooks/use-language";
import { useNear } from "@/hooks/use-near";
import { useTravel } from "@/hooks/use-travel";
import { links } from "@/lib/content";
import { everyFrame } from "@/lib/frames";
import { ORB, evening, orbRadius, sunAt } from "@/lib/ocap/evening";
import { Wall } from "@/lib/ocap/wall";
import { PACE, paceOf } from "@/lib/pace";
import { seenIn } from "@/lib/screen";
import { fill } from "@/lib/text";
import css from "./ocap.module.css";

// The family of the real panel.
const plex = IBM_Plex_Sans({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-plex", preload: false });

const MAX_MESSAGE = 90;
/** More pixels than these do not make the concrete look any better. */
const MAX_PIXELS = 1_800_000;
/** On ordinary screens it is drawn a little larger, and the edges come out clean when it shrinks. */
const MIN_RATIO = 1.2;
/** And on the ones of a phone, more than this cannot be told apart. */
const MAX_RATIO = 2;
/** The orb stays over the word, away from the text it would hide. */
const ORB_FLOOR = 0.62;
/** Above this average, in milliseconds per frame, the shadows get simpler until the machine keeps up. */
const SLOW_FRAME = 19;
const LEAST_DETAIL = 0.4;
/** Screens in which the film of the last world comes off the wall. */
const PEELING = PACE.ocap.opens;
/** Screens after which it is night, and the agent answers. */
const NIGHTFALL = 3;
/** Hour of the day after so many screens. The afternoon goes by slowly, and then it gets dark. */
const DAY: [screens: number, hour: number][] = [[PEELING, 0], [2.1, 0.24], [NIGHTFALL, 1]];
/** The next world is on the same wall: the orb goes to wait for it in the middle, and the letters sink into the concrete. */
const FAREWELL = { at: PACE.ocap.stays - 0.2, y: ORB.y };
const SINKING = { from: PACE.ocap.stays - 0.05, to: PACE.ocap.stays + 0.42 };
/** Screens after which the next world has taken the wall, and there is no need to draw this one. */
const COVERED = PACE.ocap.stays + 0.62;
const THINKING_MS = 1300;
const LETTER_MS = 22;
/** The word takes this share of the width, in one row and in two, and goes between these heights of the stage. */
const FIT = { wide: 0.92, tall: 0.88 };
const ROOM = { wide: { from: 0.1, to: 0.73 }, tall: { from: 0.095, to: 0.66 } };
/** Height of a capital and distance between two rows, in sizes of the letter. */
const CAPITAL = 0.698;
const BETWEEN = 0.1;

/** How far the pointer has to travel, in heights of the stage, for the visitor to know that the light goes with it. */
const TRIED = 1.6;

type Turn = { question: string; reply: string; source?: string; person?: boolean };

function hourAt(screens: number) {
  const next = DAY.findIndex(([at]) => screens < at);
  if (next <= 0) return next ? 1 : 0;
  const [[from, before], [to, after]] = [DAY[next - 1], DAY[next]];
  return before + ((after - before) * (screens - from)) / (to - from);
}

/** Paints the word as large as it fits between the header and the text of a stage of this height: in one row, or in two on a tall one. */
function paintWord(pen: CanvasRenderingContext2D, width: number, height: number, family: string) {
  const tall = height > width * 1.05;
  const rows = tall ? ["OC", "AP"] : ["OCAP"];
  const { from, to } = tall ? ROOM.tall : ROOM.wide;
  pen.font = `700 100px ${family}`;
  pen.letterSpacing = "-3px";
  // What is seen of each row: letters have room at their sides that nobody sees.
  const inks = rows.map((row) => {
    const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right } = pen.measureText(row);
    return { left, wide: left + right };
  });
  const block = rows.length * CAPITAL + (rows.length - 1) * BETWEEN;
  const size = Math.min((width * (tall ? FIT.tall : FIT.wide)) / Math.max(...inks.map(({ wide }) => wide)), (height * (to - from)) / (block * 100));
  pen.font = `700 ${size * 100}px ${family}`;
  pen.letterSpacing = `${-size * 3}px`;
  const top = (height * (from + to) - block * size * 100) / 2;
  rows.forEach((row, i) => pen.fillText(row, (width - inks[i].wide * size) / 2 + inks[i].left * size, top + (CAPITAL + i * (CAPITAL + BETWEEN)) * size * 100));
}

export default function Ocap() {
  const { t: { ocap } } = useLanguage();
  const still = useMedia(REDUCED_MOTION);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const near = useNear(section);
  const restarts = useContextRestarts(canvas);

  const [flat, setFlat] = useState(false);
  const [cast, setCast] = useState(false);
  const [night, setNight] = useState(false);
  const [draft, setDraft] = useState("");
  const [example, setExample] = useState(0);
  const [turn, setTurn] = useState<Turn | null>(null);
  const [said, setSaid] = useState(0);
  const [known, setKnown] = useState({ day: false, night: false });
  useDarkWorld("ocap", night);
  /** Until the wall is cast, or if it never is, its word is printed. */
  const plain = flat || !cast;

  /** What the drawing loop reads: it lives outside React because it changes on every frame. */
  const scene = useRef({ hour: 0, peel: 1, rise: 1, leaving: false, covered: false, visible: false, pointer: null as { x: number; y: number } | null, touched: 0, travelled: { day: 0, night: 0 }, thinking: false, person: false });

  useEffect(() => {
    scene.current.person = !!turn?.person;
  }, [turn]);

  useTravel(section, (screens, visible) => {
    const timeline = !still && CSS.supports("animation-timeline: view()");
    const hour = timeline ? hourAt(screens) : 1;
    scene.current.hour = hour;
    scene.current.peel = timeline ? Math.min(1, Math.max(0, screens / PEELING)) : 1;
    const sunk = timeline ? Math.min(1, Math.max(0, (screens - SINKING.from) / (SINKING.to - SINKING.from))) : 0;
    scene.current.rise = 1 - sunk * sunk * (3 - 2 * sunk);
    scene.current.leaving = timeline && screens > FAREWELL.at;
    scene.current.covered = timeline && screens > COVERED;
    scene.current.visible = visible;
    setNight(hour > 0.66);
  });

  useEffect(() => {
    const el = canvas.current;
    const box = stage.current;
    const world = section.current;
    if (!near || !el || !box || !world) return;
    let wall: Wall | null = null;
    let stop = () => {};
    let ready = false;
    let cancelled = false;
    let drawn = "";
    let peeled = 1;
    let power = 0;
    let detail = 1;
    let last = 0;
    let pace = 1000 / 60;
    const orb = { x: 0, y: 0.4 };
    let byHand: ReturnType<typeof sunAt> = null;

    const build = () => {
      const { clientWidth: width, clientHeight: height } = box;
      const ratio = Math.min(Math.max(devicePixelRatio, MIN_RATIO), MAX_RATIO, Math.sqrt(MAX_PIXELS / (width * height)));
      const family = getComputedStyle(box).getPropertyValue("--font-plex").split(",")[0];
      // The text goes up when the bars of a phone are there, and what is cast cannot move: it leaves most of that room.
      const seen = seenIn(world);
      wall?.cast(Math.round(width * ratio), Math.round(height * ratio), seen, (pen, w, h) => paintWord(pen, w, (h * (1 + 2 * seen)) / 3, family));
      ready = false;
      drawn = "";
    };

    const draw = (now: number) => {
      const { hour, peel, rise, leaving, covered, visible, pointer, touched, thinking, person } = scene.current;
      if (!wall) return;
      if (!ready) {
        ready = wall.advance();
        return;
      }
      if (!visible) return;
      const light = evening(hour, byHand = sunAt(pointer, box.clientWidth / box.clientHeight, byHand));
      const seconds = now / 1000;
      const aspect = box.clientWidth / box.clientHeight;
      // It wanders along the word by itself, and follows the visitor for a while after they move.
      const following = !leaving && pointer && now - touched < 2600;
      const goal = leaving ? { x: aspect / 2, y: FAREWELL.y } : following ? pointer : { x: aspect * (0.5 + 0.36 * Math.cos(seconds * 0.27)), y: 0.38 + 0.15 * Math.sin(seconds * 0.41) };
      if (covered) return;
      const pull = still ? 1 : following || leaving ? 0.09 : 0.022;
      orb.x += (goal.x - orb.x) * pull;
      orb.y += (Math.min(goal.y, ORB_FLOOR) - orb.y) * pull;
      const breath = thinking ? 0.72 + 0.28 * Math.sin(now / 95) : 1;
      const wanted = (person ? 0 : light.orb) * breath;
      power += (wanted - power) * (still ? 1 : 0.12);
      // By day nothing moves, so the last frame is still good.
      const filmed = peel < 1;
      const state = `${hour.toFixed(4)} ${light.sun.map((part) => part.toFixed(3))} ${power < 0.004 ? 0 : now} ${filmed}`;
      if (state === drawn) {
        if (peel !== peeled) wall.peel(peel);
        peeled = peel;
        return;
      }
      drawn = state;
      peeled = peel;
      // Only consecutive frames say how fast the machine is.
      if (now - last < 120) pace += (now - last - pace) * 0.08;
      last = now;
      if (pace > SLOW_FRAME && detail > LEAST_DETAIL) {
        detail = Math.max(LEAST_DETAIL, detail - 0.2);
        pace = 1000 / 60;
      }
      // When a person takes over, somebody switches on the lamp of the shop.
      const lamp = person ? 1 - power : 0;
      wall.light({
        sun: lamp ? [-0.52, -0.62, 0.59] : light.sun,
        sunColour: lamp ? [0.34 * lamp, 0.37 * lamp, 0.42 * lamp] : light.sunColour,
        sky: lamp ? [0.045, 0.052, 0.066] : light.sky,
        orb: { ...orb, radius: orbRadius(aspect), power },
        seconds,
        detail,
        rise,
      }, filmed);
      if (filmed) wall.peel(peel);
      setCast(true);
    };

    const watcher = new ResizeObserver(build);
    const family = getComputedStyle(box).getPropertyValue("--font-plex").split(",")[0];
    document.fonts.load(`700 100px ${family}`, "OCAP").catch(() => undefined).then(() => {
      if (cancelled) return;
      wall = Wall.create(el);
      if (!wall) return setFlat(true);
      orb.x = (box.clientWidth / box.clientHeight) * 0.8;
      watcher.observe(box);
      stop = everyFrame(draw, () => setFlat(true));
    });
    return () => {
      cancelled = true;
      wall?.dispose();
      watcher.disconnect();
      stop();
    };
  }, [near, still, restarts]);

  const ask = useCallback((text: string) => {
    const question = text.trim();
    const answer = ocap.answers.find(({ ask }) => ask === question) ?? ocap.answers.find(({ match }) => new RegExp(match, "i").test(question));
    setTurn({ question, reply: answer?.reply ?? ocap.unknown, source: answer?.source, person: !!answer && "person" in answer });
    setSaid(0);
    setExample((i) => (i + 1) % ocap.answers.length);
  }, [ocap]);

  // The agent thinks for a moment and then writes, letter by letter.
  useEffect(() => {
    if (!turn || said >= turn.reply.length) return;
    scene.current.thinking = said === 0 && !turn.person;
    const timer = setTimeout(() => {
      scene.current.thinking = false;
      setSaid(still ? turn.reply.length : said + 1);
    }, said === 0 && !still ? THINKING_MS : LETTER_MS);
    return () => clearTimeout(timer);
  }, [turn, said, still]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    ask(draft || ocap.answers[example].ask);
    setDraft("");
  };

  const follow = (event: PointerEvent) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box || still) return;
    const state = scene.current;
    const before = state.pointer;
    const pointer = state.pointer = { x: (event.clientX - box.left) / box.height, y: (event.clientY - box.top) / box.height };
    state.touched = performance.now();
    const time = night ? "night" : "day";
    if (before) state.travelled[time] += Math.hypot(pointer.x - before.x, pointer.y - before.y);
    if (state.travelled[time] > TRIED && !known[time]) setKnown({ ...known, [time]: true });
  };

  const finished = turn && said >= turn.reply.length;
  return (
    <section ref={section} className={`mundo ${plex.variable}`} style={paceOf("ocap")} data-mundo="ocap" aria-labelledby="ocap-titulo">
      <span id="ocap" className="ancla" />
      <div ref={stage} className={`escena ${css.escena}`} data-noche={night || undefined} data-plana={plain || undefined} onPointerMove={follow} onPointerDown={follow}>
        <div className={css.muro} data-mano={plain || still || known[night ? "night" : "day"] ? undefined : ocap.hand[night ? "night" : "day"]}>
          <canvas ref={canvas} aria-hidden="true" hidden={flat} data-lista={!plain || undefined} />
          <h2 id="ocap-titulo" className="solo-lector">{ocap.title}</h2>
          <p className={css.plano} aria-hidden="true">{ocap.title}</p>

          <div className={css.pie} data-mano="">
            <p className={css.frase}>{ocap.intro}</p>
            <form className={css.agente} onSubmit={submit} data-descanso={NIGHTFALL - PEELING}>
              <div role="status">
                {turn && <p className={css.pregunta}>{turn.question}</p>}
                {turn && <p className={css.respuesta} aria-label={finished ? turn.reply : undefined}>{turn.reply.slice(0, said)}</p>}
                {finished && <p className={css.fuente}>{turn.person ? ocap.person : turn.source ? fill(ocap.source, { source: turn.source }) : ocap.noSource}</p>}
              </div>
              {/* Whoever has already asked something knows who they are talking to. */}
              <label htmlFor="mensaje" className={turn ? "solo-lector" : undefined}>{ocap.label}</label>
              <div className={css.escribir}>
                <input id="mensaje" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={ocap.answers[example].ask} maxLength={MAX_MESSAGE} autoComplete="off" enterKeyHint="send" />
                <button type="submit" aria-label={ocap.send}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V5M5 11.500 12 4.500l7 7" /></svg></button>
              </div>
            </form>
          </div>

          <a className={css.codigo} href={links.ocap} target="_blank" rel="noreferrer">{ocap.code}</a>
        </div>
      </div>
    </section>
  );
}
