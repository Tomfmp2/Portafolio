"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { Anybody } from "next/font/google";
import { useContextRestarts } from "@/hooks/use-context-restarts";
import { useLanguage } from "@/hooks/use-language";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useNear } from "@/hooks/use-near";
import { useTravel } from "@/hooks/use-travel";
import { DRUMS, Drums } from "@/lib/api/drums";
import { BLANK, facesOf, paperOf } from "@/lib/api/faces";
import { Reel } from "@/lib/api/reel";
import { links } from "@/lib/content";
import { buySeat, readCabin, type Answer } from "@/lib/flight/client";
import { fill } from "@/lib/text";
import css from "./api.module.css";

// It is as wide as it is asked to be: the digits fill their drum on any screen.
const anybody = Anybody({ subsets: ["latin"], axes: ["wdth"], variable: "--font-anybody", preload: false });

const MAX_PIXELS = 3_600_000;
/** The drums turn at least this long, even when the answer is faster than the eye. */
const MIN_SPIN_MS = 420;
/** Each drum starts and stops a little after the one before. */
const START_LAG_MS = 55;
const STOP_LAG_MS = 130;
const MISSING_SEAT = "99Z";

type Question = "cabin" | "buy" | "race" | "missing";
/** What the scroll asks by itself, and after how many screens. */
const VISIT: { at: number; question: Question }[] = [{ at: 0.7, question: "cabin" }, { at: 1.35, question: "buy" }, { at: 1.95, question: "race" }];

type Reply = Answer & { question: Question; seat: string; free: string[] };

export default function Api() {
  const { t: { api }, lang } = useLanguage();
  const still = useMedia(REDUCED_MOTION);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const number = useRef<HTMLButtonElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const near = useNear(section, "60%");
  const restarts = useContextRestarts(canvas);

  const [flat, setFlat] = useState(false);
  const [painted, setPainted] = useState(false);
  const [reply, setReply] = useState<Reply | null>(null);
  const [next, setNext] = useState("");
  const [wait, setWait] = useState(0);

  const [reels] = useState(() => Array.from({ length: DRUMS }, () => new Reel(BLANK)));
  /** What the drawing loop reads: it lives outside React because it changes on every frame. */
  const scene = useRef({ visible: false, stale: true, visited: 0, played: false, order: 0, spinning: 0, free: [] as string[], tasks: [] as { at: number; run: () => void }[] });

  const ask = useCallback(async (question: Question, wanted = "") => {
    const state = scene.current;
    const another = () => state.free[Math.floor(Math.random() * state.free.length)] ?? "";
    const seat = question === "missing" ? MISSING_SEAT : question === "race" ? another() : wanted;
    const order = ++state.order;
    if (!state.spinning) {
      state.spinning = performance.now();
      if (!still) state.tasks = reels.map((reel, i) => ({ at: state.spinning + i * START_LAG_MS, run: () => reel.start() }));
    }
    const answer = await (question === "cabin" ? readCabin() : buySeat(seat, question === "race"));
    // Asked again meanwhile: only the last answer is shown.
    if (order !== state.order) return;
    if (answer.free) state.free = answer.free;
    if (question !== "missing" && (answer.status === 201 || answer.status === 409)) state.free = state.free.filter((other) => other !== seat);
    const land = () => {
      if (order !== state.order) return;
      const now = performance.now();
      const faces = facesOf(answer);
      state.spinning = 0;
      if (still) {
        reels.forEach((reel, i) => reel.show(faces[i]));
        state.stale = true;
      } else state.tasks = [...state.tasks, ...reels.map((reel, i) => ({ at: now + i * STOP_LAG_MS, run: () => reel.land(faces[i]) }))];
      setReply({ ...answer, question, seat, free: state.free });
      setWait(answer.retry);
      // The same seat again shows what the server does with a repeated request; otherwise, another one.
      const again = question === "buy" && (answer.status === 201 || answer.status === 409);
      setNext(again ? seat : another());
    };
    setTimeout(land, still ? 0 : Math.max(0, state.spinning + MIN_SPIN_MS - performance.now()));
  }, [reels, still]);

  useTravel(section, (screens, visible) => {
    const state = scene.current;
    state.visible = visible;
    if (!visible || state.played || state.spinning) return;
    const timeline = !still && CSS.supports("animation-timeline: view()");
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
    let frame = 0;
    let last = 0;

    const place = () => {
      const { clientWidth: width, clientHeight: height } = box;
      const { offsetLeft: left, offsetTop: top, offsetWidth, offsetHeight } = button;
      const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height)));
      const family = getComputedStyle(box).getPropertyValue("--font-anybody").split(",")[0];
      drums.resize(width, height, ratio, { left, top, width: offsetWidth, height: offsetHeight }, family, getComputedStyle(labels.current!).display === "grid");
      scene.current.stale = true;
    };

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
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
      drums.draw(reels);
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
      frame = requestAnimationFrame(draw);
    });
    return () => {
      cancelled = true;
      watcher.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [near, reels, restarts]);

  const play = (question: Question, seat?: string) => {
    scene.current.played = true;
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

  const digits = new Intl.NumberFormat(lang, { maximumSignificantDigits: 2 });
  const labelsOf = ({ status, question, seat, free, margin, trip, server }: Reply) => {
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
    <section ref={section} className={`mundo ${css.mundo} ${anybody.variable}`} data-mundo="api" aria-labelledby="api-titulo">
      <span id="api" className="ancla" />
      <div ref={stage} className={`escena ${css.escena}`}>
        <div className={css.tambor} style={{ backgroundColor: paperOf(reply?.status ?? 200) }}>
          <canvas ref={canvas} aria-hidden="true" hidden={flat} data-lista={painted || undefined} />
          <h2 id="api-titulo" className="solo-lector">{api.title}</h2>

          <button
            ref={number}
            type="button"
            className={css.numero}
            aria-label={fill(api.buy, { seat: next })}
            onClick={() => (next ? play("buy", next) : play("cabin"))}
            onPointerMove={(event) => pull(event, event.buttons > 0)}
            onPointerDown={(event) => pull(event, true)}
            onPointerUp={release}
            onPointerLeave={release}
            onPointerCancel={release}
          >
            {flat && reply && Array.from(String(reply.status).padStart(3, "0"), (digit, i) => <span key={i} aria-hidden="true">{digit}</span>)}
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
