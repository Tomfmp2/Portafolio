"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { useContextRestarts } from "@/hooks/use-context-restarts";
import { useLanguage } from "@/hooks/use-language";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useNear } from "@/hooks/use-near";
import { useTravel } from "@/hooks/use-travel";
import { DRUMS, Drums } from "@/lib/api/drums";
import { BLANK, facesOf, paperOf, plateFaces } from "@/lib/api/faces";
import { Reel, type Face } from "@/lib/api/reel";
import { links } from "@/lib/content";
import { buySeat, readCabin, type Answer } from "@/lib/flight/client";
import { everyFrame } from "@/lib/frames";
import { PACE, paceOf } from "@/lib/pace";
import { fill } from "@/lib/text";
import { anybody } from "../fonts";
import css from "./api.module.css";

const MAX_PIXELS = 3_600_000;
/** The drums turn at least this long, even when the answer is faster than the eye. */
const MIN_SPIN_MS = 420;
/** Each drum starts and stops a little after the one before. */
const START_LAG_MS = 55;
const STOP_LAG_MS = 130;
const MISSING_SEAT = "99Z";

const ease = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

type Question = "cabin" | "buy" | "race" | "missing";
/**
 * What the scroll asks by itself, and after how many screens. The first answer has to be there
 * before the drums are seen: it is the number that the last world leaves on the wall.
 */
const VISIT: { at: number; question: Question }[] = [{ at: 0.02, question: "cabin" }, { at: 1.85, question: "buy" }, { at: 2.95, question: "race" }];

/** How much they give in before the next question, in faces: something is about to go off. */
const STRAIN = 0.075;

/** Screens after which the drums stop on the digits of the plate that comes next, and those in which they get to it. */
const PLATED = PACE.api.stays - 0.35;
const LEAVES = { from: PACE.api.stays, to: PACE.api.stays + PACE.taller.opens * 0.63 };
/** Height of a capital of the plate, for each unit of width of its place: the same as LETTER in lib/taller/plate.ts. */
const CAPITAL = 184 / 96;

/** The last three places on the plate of the next world. */
function placesOf(next: Element | null | undefined) {
  const places = [...(next?.querySelectorAll<HTMLElement>("[data-puestos] > *") ?? [])].slice(-DRUMS);
  const [first, , last] = places;
  if (!first || !last) return null;
  let [left, top] = [first.offsetLeft, first.offsetTop + first.offsetHeight / 2];
  for (let parent = first.offsetParent as HTMLElement | null; parent && !parent.dataset.placa; parent = parent.offsetParent as HTMLElement | null) {
    left += parent.offsetLeft;
    top += parent.offsetTop;
  }
  const height = first.offsetWidth * CAPITAL;
  return { left, top: top - height / 2, width: last.offsetLeft + last.offsetWidth - first.offsetLeft, height };
}

type Reply = Answer & { question: Question; seat: string; free: string[] };

export default function Api() {
  const { t: { api }, lang } = useLanguage();
  const still = useMedia(REDUCED_MOTION);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const number = useRef<HTMLButtonElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const near = useNear(section);
  const restarts = useContextRestarts(canvas);

  const [flat, setFlat] = useState(false);
  const [painted, setPainted] = useState(false);
  const [reply, setReply] = useState<Reply | null>(null);
  const [next, setNext] = useState("");
  const [plated, setPlated] = useState(false);
  const [wait, setWait] = useState(0);
  const [bought, setBought] = useState(false);

  const [reels] = useState(() => Array.from({ length: DRUMS }, () => new Reel(BLANK)));
  /** What the drawing loop reads: it lives outside React because it changes on every frame. */
  const scene = useRef({ visible: false, stale: true, visited: 0, played: false, plated: false, toggled: 0, leaving: 0, answer: Array<Face>(DRUMS).fill(BLANK), order: 0, spinning: 0, free: [] as string[], tasks: [] as { at: number; run: () => void }[] });

  /** Lets the drums run, unless they already do. */
  const start = useCallback(() => {
    const state = scene.current;
    if (state.spinning) return;
    state.spinning = performance.now();
    if (!still) state.tasks = reels.map((reel, i) => ({ at: state.spinning + i * START_LAG_MS, run: () => reel.start() }));
  }, [reels, still]);

  /** Stops them, one after the other, on the last answer or on the plate. */
  const land = useCallback(() => {
    const state = scene.current;
    const now = performance.now();
    const before = section.current?.nextElementSibling?.querySelector<HTMLElement>("[data-placa]")?.dataset.placa;
    const faces = state.plated ? plateFaces(before ?? "") : state.answer;
    state.spinning = 0;
    if (still) {
      reels.forEach((reel, i) => reel.show(faces[i]));
      state.stale = true;
    } else state.tasks = [...state.tasks, ...reels.map((reel, i) => ({ at: now + i * STOP_LAG_MS, run: () => reel.land(faces[i]) }))];
  }, [reels, still]);

  const ask = useCallback(async (question: Question, wanted = "") => {
    const state = scene.current;
    const another = () => state.free[Math.floor(Math.random() * state.free.length)] ?? "";
    const seat = question === "missing" ? MISSING_SEAT : question === "race" ? another() : wanted;
    const order = ++state.order;
    if (!state.plated) start();
    const answer = await (question === "cabin" ? readCabin() : buySeat(seat, question === "race"));
    // Asked again meanwhile: only the last answer is shown.
    if (order !== state.order) return;
    if (answer.free) state.free = answer.free;
    if (question !== "missing" && (answer.status === 201 || answer.status === 409)) state.free = state.free.filter((other) => other !== seat);
    const show = () => {
      if (order !== state.order) return;
      state.answer = facesOf(answer);
      if (!state.plated) land();
      setReply({ ...answer, question, seat, free: state.free });
      setWait(answer.retry);
      // The same seat again shows what the server does with a repeated request; otherwise, another one.
      const again = question === "buy" && (answer.status === 201 || answer.status === 409);
      setNext(again ? seat : another());
    };
    setTimeout(show, still ? 0 : Math.max(0, state.spinning + MIN_SPIN_MS - performance.now()));
  }, [land, start, still]);

  useTravel(section, (screens, visible) => {
    const state = scene.current;
    state.visible = visible;
    const timeline = !still && CSS.supports("animation-timeline: view()");
    const leaving = timeline ? ease((screens - LEAVES.from) / (LEAVES.to - LEAVES.from)) : 0;
    if (leaving !== state.leaving) state.stale = true;
    state.leaving = leaving;
    const onPlate = timeline && screens > PLATED;
    if (onPlate !== state.plated) {
      state.plated = onPlate;
      setPlated(onPlate);
      start();
      const toggled = ++state.toggled;
      setTimeout(() => toggled === state.toggled && land(), MIN_SPIN_MS);
    }
    if (!visible || state.spinning || state.plated) return;
    if (timeline) {
      const last = state.played ? undefined : VISIT.findLast(({ at }) => screens >= at);
      const coming = (state.played ? undefined : VISIT.find(({ at }) => screens < at)?.at) ?? PLATED;
      const from = last?.at ?? VISIT[0].at;
      const strain = STRAIN * Math.min(1, Math.max(0, (screens - from) / (coming - from))) ** 4;
      reels.forEach((reel) => reel.hold(strain));
    }
    if (state.played) return;
    const steps = timeline ? VISIT.filter(({ at }) => screens >= at).length : 1;
    if (steps <= state.visited) return;
    state.visited++;
    ask(VISIT[state.visited - 1].question, next);
  });

  // The wait that the server asks for, second by second.
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  useEffect(() => {
    const el = canvas.current;
    const box = stage.current;
    const button = number.current;
    if (!near || !el || !box || !button) return;
    const drums = Drums.create(el);
    if (!drums) return setFlat(true);
    let stop = () => {};
    let last = 0;
    let to = { left: 0, top: 0, width: 1, height: 1 };
    let painted = "";

    const place = () => {
      const { clientWidth: width, clientHeight: height } = box;
      const { offsetLeft: left, offsetTop: top, offsetWidth, offsetHeight } = button;
      const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height)));
      const family = getComputedStyle(box).getPropertyValue("--font-anybody").split(",")[0];
      const digits = { left, top, width: offsetWidth, height: offsetHeight };
      const whole = getComputedStyle(labels.current!).display === "grid";
      const sheet = `${width} ${height} ${ratio} ${offsetWidth} ${whole}`;
      if (sheet === painted) drums.move(digits);
      else drums.resize(width, height, ratio, digits, family, whole);
      painted = sheet;
      reels.forEach((reel) => { reel.below = drums.below; });
      to = placesOf(section.current?.nextElementSibling) ?? { left, top, width: offsetWidth, height: offsetHeight };
      scene.current.stale = true;
    };

    const draw = (now: number) => {
      const seconds = Math.min(0.05, (now - last) / 1000);
      last = now;
      const state = scene.current;
      const due = state.tasks.filter(({ at }) => at <= now);
      state.tasks = state.tasks.filter(({ at }) => at > now);
      due.forEach(({ run }) => run());
      if (!drums.ready) return;
      const moving = reels.some((reel) => !reel.still);
      if (!moving && !state.stale) return;
      reels.forEach((reel) => reel.advance(seconds));
      if (!state.visible && !state.stale) return;
      drums.draw(reels, { to, progress: state.leaving });
      state.stale = false;
      reels.forEach((reel, i) => {
        const label = labels.current?.children[i] as HTMLElement | undefined;
        if (label) label.style.transform = reel.offset ? `translate3d(0, ${(reel.offset * drums.face).toFixed(1)}px, 0)` : "";
      });
      setPainted(true);
    };

    const watcher = new ResizeObserver(place);
    let cancelled = false;
    const family = getComputedStyle(box).getPropertyValue("--font-anybody").split(",")[0];
    document.fonts.load(`900 100px ${family}`, "0123456789").catch(() => undefined).then(() => {
      if (cancelled) return;
      watcher.observe(box);
      watcher.observe(button);
      stop = everyFrame(draw, () => setFlat(true));
    });
    return () => {
      cancelled = true;
      watcher.disconnect();
      stop();
    };
  }, [near, reels, restarts]);

  const play = (question: Question, seat?: string) => {
    scene.current.played = true;
    if (question === "buy") setBought(true);
    ask(question, seat);
  };

  /** The drum under the hand follows it, and the others a little less. */
  const pull = (event: PointerEvent, held: boolean) => {
    if (still) return;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const drum = Math.floor(((event.clientX - left) / width) * DRUMS);
    const depth = held ? 0.05 + Math.max(0, (event.clientY - top) / height - 0.5) * 0.05 : 0.018;
    reels.forEach((reel, i) => reel.hold(depth / (1 + Math.abs(i - drum) * (held ? 0.8 : 6))));
  };
  const release = () => reels.forEach((reel) => reel.hold(0));

  const labelsOf = ({ status, question, seat, free, margin, trip, server }: Reply) => {
    const digits = new Intl.NumberFormat(lang, { maximumSignificantDigits: 2 });
    const values = { seat, next, free: free.length, margin: digits.format(margin ?? 0), seconds: wait, trip: Math.round(trip), server: digits.format(server) };
    const { says, hints } = api;
    const [said, hint] =
      status === 200 ? [says.cabin, hints.buy]
      : margin !== undefined ? [says.race, hints.buy]
      : status === 201 ? [says.booked, hints.again]
      : status === 409 ? [says.sold, hints.insist]
      : status === 422 ? [says.missing, hints.buy]
      : status === 429 ? [says.limited, wait ? hints.wait : hints.buy]
      : [says.failed, hints.retry];
    return [said, hint, status ? api.timing : ""].map((sentence) => fill(sentence, values));
  };
  const shown = reply && labelsOf(reply);

  return (
    <section ref={section} className={`mundo ${css.mundo} ${anybody.variable}`} style={paceOf("api")} data-mundo="api" aria-labelledby="api-titulo">
      <span id="api" className="ancla" />
      <div ref={stage} className={`escena ${css.escena}`} data-placa-lista={plated || undefined}>
        <div className={css.tambor} style={{ backgroundColor: paperOf(reply?.status ?? 200) }}>
          <canvas ref={canvas} aria-hidden="true" hidden={flat} data-lista={(painted && !flat) || undefined} />
          <h2 id="api-titulo" className="solo-lector">{api.title}</h2>

          <button
            ref={number}
            type="button"
            data-cifras=""
            className={css.numero}
            aria-label={fill(api.buy, { seat: next })}
            data-mano={next && !bought && !plated ? fill(api.buy, { seat: next }) : undefined}
            onClick={() => (next ? play("buy", next) : play("cabin"))}
            onPointerMove={(event) => pull(event, event.buttons > 0)}
            onPointerDown={(event) => pull(event, true)}
            onPointerUp={release}
            onPointerLeave={release}
            onPointerCancel={release}
          >
            {reply && Array.from(String(reply.status).padStart(3, "0"), (digit, i) => <span key={i} aria-hidden="true">{digit}</span>)}
          </button>

          <div ref={labels} className={css.rotulos} role="status">
            {shown?.map((sentence, i) => <p key={i}>{i === 0 && <span className="solo-lector">{reply?.status}. </span>}{sentence}</p>)}
          </div>

          <div className={css.otras}>
            <button type="button" onClick={() => play("race")}>{api.race}</button>
            <button type="button" onClick={() => play("missing")}>{api.missing}</button>
            <a href={links.portfolio} target="_blank" rel="noreferrer">{api.code}</a>
          </div>
        </div>
      </div>
    </section>
  );
}
