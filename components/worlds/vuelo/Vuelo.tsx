"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { B612, B612_Mono } from "next/font/google";
import { useLanguage } from "@/hooks/use-language";
import { useNear } from "@/hooks/use-near";
import { SEATS } from "@/lib/flight/cabin";
import { askForSeat, readCabin, type Answer, type Pass } from "@/lib/flight/client";
import { links, type Content } from "@/lib/content";
import { fill } from "@/lib/text";
import BoardingPass from "./BoardingPass";
import Cabin from "./Cabin";
import Panel, { type Message } from "./Panel";
import css from "./vuelo.module.css";

// The typeface that Airbus commissioned for the screens of its cockpits.
const b612 = B612({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-b612", preload: false });
const b612Mono = B612_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-b612-mono", preload: false });

const MISSING_SEAT = "14J";
const BURST = 10;
/** How long the one who won the race stays in the seat: that booking is not stored either. */
const RIVAL_STAYS_MS = 3200;

/** Drawing, size in rows of seats, height on the screen, seconds to cross it and where it starts. */
const CLOUDS = [
  { shape: 0, size: 9, at: 4, seconds: 46, start: 0.1 },
  { shape: 2, size: 6, at: 30, seconds: 62, start: 0.72 },
  { shape: 1, size: 7.5, at: 58, seconds: 52, start: 0.4 },
  { shape: 3, size: 5, at: 82, seconds: 70, start: 0.9 },
  { shape: 2, size: 11, at: 88, seconds: 38, start: 0.2 },
  { shape: 0, size: 5, at: 16, seconds: 74, start: 0.55 },
];
const NEAR_CLOUDS = [
  { shape: 1, size: 13, at: -9, seconds: 19, start: 0.35 },
  { shape: 2, size: 15, at: 99, seconds: 16, start: 0.8 },
];

type Cloud = (typeof CLOUDS)[number];

const cloudStyle = ({ shape, size, at, seconds, start }: Cloud) =>
  ({ "--forma": shape, "--tamano": size, "--altura": `${at}%`, "--cruce": `${seconds}s`, "--salida": `${-seconds * start}s` }) as CSSProperties;

interface CabinState {
  status: "loading" | "ready" | "error";
  sold: Record<string, number>;
}

/** What the panel says, kept apart from the language it says it in. */
interface Notice {
  tone: Message["tone"];
  code?: number;
  key: keyof Content["vuelo"]["messages"];
  values?: Record<string, string | number>;
}

export default function Vuelo() {
  const { t: { vuelo }, lang } = useLanguage();
  const section = useRef<HTMLElement>(null);
  const near = useNear(section);

  const [cabin, setCabin] = useState<CabinState>({ status: "loading", sold: {} });
  const [attempt, setAttempt] = useState(0);
  const [mine, setMine] = useState<string | null>(null);
  const [rival, setRival] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [notice, setNotice] = useState<Notice>({ tone: "idle", key: "idle" });
  const [pass, setPass] = useState<Pass | null>(null);
  const [wait, setWait] = useState(0);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    if (!near) return;
    const request = new AbortController();
    readCabin(request.signal)
      .then((sold) => setCabin({ status: "ready", sold }))
      .catch(() => request.signal.aborted || setCabin({ status: "error", sold: {} }));
    return () => request.abort();
  }, [near, attempt]);

  // The server says how long to wait; meanwhile the plane goes through turbulence.
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  useEffect(() => {
    if (!rival) return;
    const timer = setTimeout(() => setRival(null), RIVAL_STAYS_MS);
    return () => clearTimeout(timer);
  }, [rival]);

  const show = useCallback((seat: string, result: Answer) => {
    const { status: code, reason, margin, retry } = result;
    const values = { seat, ms: new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(margin ?? 0) };
    setAnswer(result);
    if (result.pass) {
      setMine(seat);
      setPass(result.pass);
      setNotice({ tone: "good", code, key: margin === undefined ? "booked" : "raceWon", values });
    } else if (code === 409) {
      setRefused(seat);
      if (reason === "race") setRival(seat);
      setNotice({ tone: "warn", code, key: reason === "race" ? "raceLost" : "sold", values });
    } else if (code === 422) {
      setNotice({ tone: "warn", code, key: "missing", values });
    } else if (code === 429) {
      setWait(retry);
      setNotice({ tone: "bad", code, key: "limited" });
    } else {
      setNotice({ tone: "bad", code, key: "failed" });
    }
  }, [lang]);

  const ask = useCallback(async (seat: string, times = 1, withRival = false) => {
    setAsked(seat);
    setRefused(null);
    setPass(null);
    setNotice({ tone: "idle", key: "sending", values: { seat } });
    try {
      const answers = await Promise.all(Array.from({ length: times }, () => askForSeat(seat, withRival)));
      const stopped = answers.filter(({ status }) => status === 429);
      show(seat, stopped[0] ?? answers[0]);
      if (times > 1 && stopped.length) setNotice({ tone: "bad", code: 429, key: "burst", values: { ok: times - stopped.length, refused: stopped.length } });
    } catch {
      setNotice({ tone: "bad", key: "failed" });
    } finally {
      setAsked(null);
    }
  }, [show]);

  const freeSeat = () => {
    const free = SEATS.filter((seat) => !(seat in cabin.sold) && seat !== mine);
    return free[Math.floor(Math.random() * free.length)];
  };

  const sold = rival ? { ...cabin.sold, [rival]: 0 } : cabin.sold;
  const message: Message = { tone: notice.tone, code: notice.code, text: fill(vuelo.messages[notice.key], notice.values ?? {}) };

  return (
    <section ref={section} className={`mundo ${css.mundo} ${b612.variable} ${b612Mono.variable}`} data-mundo="vuelo" aria-labelledby="vuelo-titulo">
      <span id="vuelo" className="ancla" />
      <div className={`escena ${css.escena}`}>
        <div className={css.vista} data-cerca={near || undefined} data-turbulencia={wait > 0 || undefined}>
          <div className={css.nubes} aria-hidden="true">{CLOUDS.map((cloud) => <i key={cloud.start} style={cloudStyle(cloud)} />)}</div>

          <div className={css.ruta}>
            <div className={css.avion} data-lista={drawn || undefined}>
              <div className={css.fuselaje}>
                {near && <img src="/vuelo/avion.webp" alt="" width={1696} height={1968} decoding="async" onLoad={() => setDrawn(true)} />}
                <span className={css.matricula} aria-hidden="true">HK-2027</span>
                <Cabin sold={sold} mine={mine} asked={asked} refused={refused} onAsk={ask} />
              </div>
            </div>
          </div>

          <div className={`${css.nubes} ${css.cerca}`} aria-hidden="true">{NEAR_CLOUDS.map((cloud) => <i key={cloud.start} style={cloudStyle(cloud)} />)}</div>

          <header className={css.texto}>
            <h2 id="vuelo-titulo">{vuelo.title}</h2>
            <p>{vuelo.intro}</p>
            <p className={css.origen}>{vuelo.origin} <a href={links.tiquetes} target="_blank" rel="noreferrer">{vuelo.code}</a></p>
          </header>

          <div className={css.senales}>
            <button type="button" onClick={() => ask(MISSING_SEAT)}>{fill(vuelo.tests.missing, { seat: MISSING_SEAT })}</button>
            <button type="button" onClick={() => ask(freeSeat(), 1, true)}>{vuelo.tests.race}</button>
            <button type="button" onClick={() => ask(freeSeat(), BURST)}>{fill(vuelo.tests.burst, { times: BURST })}</button>
          </div>

          <div className={css.mandos}>
            {pass && <BoardingPass key={pass.locator} pass={pass} onClose={() => setPass(null)} />}
            <Panel answer={answer} message={message} turbulence={wait > 0} sending={!!asked} />
          </div>

          {cabin.status === "error" && (
            <p className={css.aviso} role="alert">{vuelo.cabinError} <button type="button" onClick={() => setAttempt(attempt + 1)}>{vuelo.retry}</button></p>
          )}

          <div className={css.pared} aria-hidden="true">{near && <img src="/vuelo/pared.webp" alt="" decoding="async" />}</div>
        </div>
      </div>
    </section>
  );
}
