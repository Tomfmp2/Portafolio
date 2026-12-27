"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { IBM_Plex_Sans_Condensed } from "next/font/google";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useLanguage } from "@/hooks/use-language";
import { useTravel } from "@/hooks/use-travel";
import { links } from "@/lib/content";
import { pause, travel } from "@/lib/ocap/capsule";
import { TALL, WIDE, type Station, type Stretch } from "@/lib/ocap/geometry";
import { fill } from "@/lib/text";
import { SHAPES } from "@/lib/worlds";
import { PipesBack, PipesFront, type StationState } from "./Pipes";
import css from "./ocap.module.css";

// The family of the real panel, in the width of an enamel sign.
const plex = IBM_Plex_Sans_Condensed({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-plex", preload: false });

const STATIONS: Station[] = ["o", "c", "a", "p"];
const PROVIDERS = ["Gemini", "OpenAI", "Claude", "Ollama"];
/** Units of the drawing per second. */
const SPEED = 1050;
const REPLY_SPEED = 1700;
const MAX_MESSAGE = 120;

type Note = { state: StationState; text: string };
type Sender = "agent" | "team" | "backup";

export default function Ocap() {
  const { t } = useLanguage();
  const { ocap } = t;
  const still = useMedia(REDUCED_MOTION);
  const tall = useMedia("(max-width: 700px)");
  const layout = tall ? TALL : WIDE;

  const section = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const capsule = useRef<HTMLDivElement>(null);
  const memory = useRef<HTMLDivElement>(null);
  const documents = useRef<HTMLDivElement>(null);
  const trip = useRef<AbortController | null>(null);

  const [channel, setChannel] = useState(0);
  const [person, setPerson] = useState(false);
  const [provider, setProvider] = useState(0);
  const [cut, setCut] = useState(false);
  const [draft, setDraft] = useState("");
  const [asked, setAsked] = useState("");
  const [notes, setNotes] = useState<Partial<Record<Station, Note>>>({});
  const [reply, setReply] = useState<{ from: Sender; text: string } | null>(null);
  const [selected, setSelected] = useState<Station>("o");

  // The levers can be moved while a message is on its way: each station reads them when it gets there.
  const levers = useRef({ channel, person, provider, cut });
  useEffect(() => {
    levers.current = { channel, person, provider, cut };
  });

  const send = useCallback(async (text: string) => {
    const message = text.trim();
    const frame = box.current;
    const body = capsule.current;
    if (!message || !frame || !body) return;
    trip.current?.abort();
    const journey = new AbortController();
    trip.current = journey;
    const { signal } = journey;

    const mark = (id: Station, state: StationState, note: string) => {
      setNotes((all) => ({ ...all, [id]: { state, text: note } }));
      setSelected(id);
    };
    const go = async (stretches: Stretch[], el: HTMLElement = body, speed = SPEED) => {
      if (!still) await travel(el, frame, layout, stretches, speed, signal);
    };
    const wait = (ms: number) => pause(still ? 0 : ms, signal);
    const hide = () => [body, memory.current, documents.current].forEach((el) => el && (el.style.visibility = "hidden"));
    const answer = ocap.answers.find(({ ask }) => ask === message) ?? ocap.answers.find(({ match }) => new RegExp(match, "i").test(message));

    hide();
    body.dataset.lleva = "pregunta";
    setAsked(message);
    setReply(null);
    setNotes({});
    try {
      mark("o", "active", fill(ocap.o.note, { channel: ocap.o.channels[levers.current.channel] }));
      await go(["in", "o"]);
      setNotes((all) => ({ ...all, o: { state: "done", text: fill(ocap.o.note, { channel: ocap.o.channels[levers.current.channel] }) } }));
      mark("c", "active", ocap.c.note);
      await go(["oc"]);
      if (levers.current.person) {
        mark("c", "done", ocap.c.personNote);
        await go(["cDown", "team"]);
        hide();
        setReply({ from: "team", text: ocap.held });
        return;
      }
      await go(["cUp"]);
      mark("c", "done", ocap.c.note);
      await go(["ca", "bar"]);
      mark("a", "active", ocap.a.waiting);
      if (memory.current && documents.current) await Promise.all([go(["memory"], memory.current, 620), go(["documents"], documents.current, 620)]);
      mark("a", "done", answer ? fill(ocap.a.note, { source: answer.source }) : ocap.a.nothing);
      await wait(620);
      [memory.current, documents.current].forEach((el) => el && (el.style.visibility = "hidden"));
      const model = PROVIDERS[levers.current.provider];
      mark("p", "active", model);
      await go(["ap", "p"]);
      const failed = levers.current.cut;
      mark("p", failed ? "failed" : "done", fill(failed ? ocap.p.failed : ocap.p.note, { provider: model }));
      await wait(failed ? 900 : 260);
      body.dataset.lleva = failed ? "respaldo" : "respuesta";
      await go(["reply"], body, REPLY_SPEED);
      hide();
      setReply(failed ? { from: "backup", text: ocap.backup } : { from: "agent", text: answer?.reply ?? ocap.unknown });
      if (!failed && answer && "handover" in answer && answer.handover) setPerson(true);
    } catch {
      // A newer message, or leaving the page, cut this one short.
    }
  }, [layout, ocap, still]);

  useEffect(() => () => trip.current?.abort(), []);

  // The first message sends itself, so the tubes are already working when the visitor arrives.
  const greeted = useRef(false);
  useTravel(section, (screens, visible) => {
    const flat = still || !CSS.supports("animation-timeline: view()");
    if (greeted.current || !visible || screens < (flat ? -0.4 : 0.72)) return;
    greeted.current = true;
    void send(ocap.answers[0].ask);
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(draft);
    setDraft("");
  };

  const states = Object.fromEntries(STATIONS.map((id) => [id, notes[id]?.state])) as Partial<Record<Station, StationState>>;
  const controls: Record<Station, ReactNode> = {
    o: (
      <fieldset className={css.opciones}>
        <legend className="solo-lector">{ocap.o.name}</legend>
        {ocap.o.channels.map((name, i) => (
          <label key={name}><input type="radio" name="canal" checked={channel === i} onChange={() => setChannel(i)} /><span>{name}</span></label>
        ))}
      </fieldset>
    ),
    c: <label className={css.palanca}><input type="checkbox" role="switch" checked={person} onChange={(event) => setPerson(event.target.checked)} /><span>{ocap.c.person}</span></label>,
    a: null,
    p: (
      <>
        <fieldset className={css.opciones}>
          <legend className="solo-lector">{ocap.p.name}</legend>
          {PROVIDERS.map((name, i) => (
            <label key={name}><input type="radio" name="proveedor" checked={provider === i} onChange={() => setProvider(i)} /><span>{name}</span></label>
          ))}
        </fieldset>
        <label className={css.palanca}><input type="checkbox" role="switch" checked={cut} onChange={(event) => setCut(event.target.checked)} /><span>{ocap.p.cut}</span></label>
      </>
    ),
  };

  return (
    <section ref={section} className={`mundo ${css.mundo} ${plex.variable}`} data-mundo="ocap" aria-labelledby="ocap-titulo">
      <span id="ocap" className="ancla" />
      <div className={`escena ${css.escena}`}>
        <svg className={css.globo} viewBox="0 0 48 48" aria-hidden="true"><path d={SHAPES.ocap} /></svg>
        <div className={css.fondo} aria-hidden="true" />

        <div className={css.sala}>
          <header className={css.entrada}>
            <h2 id="ocap-titulo" className="solo-lector">{ocap.title}</h2>
            <p>{ocap.intro} <span>{ocap.invite}</span> <a href={links.ocap} target="_blank" rel="noreferrer">{ocap.code}</a></p>
          </header>

          <div className={css.central} style={{ "--razon": layout.width / layout.height } as CSSProperties}>
            <div ref={box} className={css.tubos}>
              <PipesBack layout={layout} states={states} />
              <div ref={memory} className={css.papel} aria-hidden="true" />
              <div ref={documents} className={css.papel} aria-hidden="true" />
              <div ref={capsule} className={css.capsula} aria-hidden="true"><span>{asked}</span></div>
              <PipesFront layout={layout} />
              {/* On a phone there is room for one sign: touching a letter brings its own. */}
              <div className={css.letras} role="group" aria-label={ocap.stations}>
                {STATIONS.map((id) => <button key={id} type="button" aria-pressed={selected === id} aria-label={ocap[id].name} onClick={() => setSelected(id)} />)}
              </div>
            </div>
            <ol className={css.placas}>
              {STATIONS.map((id) => (
                <li key={id} data-estado={states[id]} data-elegida={selected === id || undefined}>
                  <h3>{ocap[id].name}</h3>
                  <p>{ocap[id].text}</p>
                  {controls[id]}
                  <output>{notes[id]?.text ?? (id === "a" ? ocap.a.waiting : "")}</output>
                </li>
              ))}
            </ol>
          </div>

          <div className={css.chat}>
            <form onSubmit={submit}>
              <label htmlFor="mensaje">{ocap.label}</label>
              <div className={css.escribir}>
                <input id="mensaje" aria-label={ocap.label} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={tall ? ocap.label : ocap.placeholder} maxLength={MAX_MESSAGE} autoComplete="off" enterKeyHint="send" />
                <button type="submit" aria-label={ocap.send}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.200 21 3l-6.500 18-3.700-7.800z" /></svg></button>
              </div>
              <p className={css.pruebas}>
                {ocap.answers.map(({ ask }) => <button key={ask} type="button" onClick={() => void send(ask)}>{ask}</button>)}
              </p>
            </form>
            <div className={css.respuesta} data-de={reply?.from} role="status">
              {reply ? <><strong>{ocap.from[reply.from]}</strong><p>{reply.text}</p></> : <p>{asked ? `«${asked}»` : ocap.empty}</p>}
            </div>
            <p className={css.honesto}>{ocap.honest}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
