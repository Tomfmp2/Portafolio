"use client";

import type { CSSProperties } from "react";
import { useLanguage } from "@/hooks/use-language";
import type { Answer } from "@/lib/flight/client";
import { STEPS } from "@/lib/flight/trace";
import { fill } from "@/lib/text";
import css from "./panel.module.css";

export interface Message {
  tone: "idle" | "good" | "warn" | "bad";
  code?: number;
  text: string;
}

interface Props {
  answer: Answer | null;
  message: Message;
  turbulence: boolean;
  sending: boolean;
}

/** A systems page of the cockpit: each step of the request is a valve, and the refused one stays shut. */
export default function Panel({ answer, message, turbulence, sending }: Props) {
  const { t: { vuelo }, lang } = useLanguage();
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  const refused = !!answer && answer.status >= 400;
  return (
    <section className={css.panel} aria-label={vuelo.panel}>
      <div className={css.pantalla} data-tono={message.tone} data-enviando={sending || undefined}>
        <p className={css.titulo} aria-hidden="true">
          <span>{vuelo.request}</span>
          <code>POST /api/flight/bookings</code>
          <svg viewBox="0 0 24 24" data-prendida={turbulence || undefined}><path d="M12 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM6 10.500C8 9.300 16 9.300 18 10.500l-1 6.500H7l-1-6.500ZM3 19l7-1.200v3L3 22v-3Zm18 0-7-1.200v3l7 1.200v-3Z" /></svg>
        </p>
        <ol className={css.pasos}>
          {STEPS.map((step, i) => {
            const timing = answer?.steps[i];
            const state = !timing ? "idle" : refused && i === answer.steps.length - 1 ? "shut" : "open";
            return (
              <li key={step} data-estado={state} style={{ "--i": i } as CSSProperties}>
                <i aria-hidden="true" />
                <span>{vuelo.steps[step]}</span>
                <b>{timing ? number.format(timing.ms) : "--"}</b>
              </li>
            );
          })}
        </ol>
        <p className={css.mensaje} role="status">
          {message.code && <strong>{message.code}</strong>} {message.text}
        </p>
        <p className={css.tiempo}>{answer ? fill(vuelo.timing, { server: number.format(answer.server), trip: Math.round(answer.trip) }) : vuelo.units}</p>
      </div>
    </section>
  );
}
