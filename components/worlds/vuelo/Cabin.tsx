"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useLanguage } from "@/hooks/use-language";
import { LETTERS, ROWS, SEATS } from "@/lib/flight/cabin";
import { fill } from "@/lib/text";
import css from "./vuelo.module.css";

const EMPTY = 0;
const VISITOR = 1;
const FIRST_PASSENGER = 2;

interface Props {
  sold: Record<string, number>;
  mine: string | null;
  asked: string | null;
  /** The seat whose passenger protests. */
  refused: string | null;
  onAsk: (seat: string) => void;
}

/** The seats are laid out nose up; on a wide screen the whole plane is turned, so the arrows turn with it. */
export default function Cabin({ sold, mine, asked, refused, onAsk }: Props) {
  const { t: { vuelo } } = useLanguage();
  const grid = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(SEATS[0]);

  const move = (event: KeyboardEvent) => {
    const flying = getComputedStyle(grid.current!).getPropertyValue("--vertical").trim() !== "1";
    // [rows, letters] that each arrow moves, with the nose up and with the nose to the right.
    const steps: Record<string, [number, number]> = flying
      ? { ArrowRight: [-1, 0], ArrowLeft: [1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }
      : { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    const at = SEATS.indexOf(focused);
    const row = Math.min(ROWS - 1, Math.max(0, Math.floor(at / LETTERS.length) + step[0]));
    const letter = Math.min(LETTERS.length - 1, Math.max(0, (at % LETTERS.length) + step[1]));
    const next = SEATS[row * LETTERS.length + letter];
    setFocused(next);
    grid.current?.querySelector<HTMLElement>(`[data-silla="${next}"]`)?.focus();
  };

  return (
    <div ref={grid} className={css.sillas} role="group" aria-label={vuelo.seats} onKeyDown={move}>
      {SEATS.map((seat, i) => {
        const look = seat === mine ? VISITOR : seat in sold ? sold[seat] + FIRST_PASSENGER : EMPTY;
        const state = seat === mine ? "yours" : seat in sold ? "sold" : "free";
        return (
          <button
            key={seat}
            type="button"
            data-silla={seat}
            data-estado={state}
            data-pedida={asked === seat || undefined}
            data-protesta={refused === seat || undefined}
            tabIndex={seat === focused ? 0 : -1}
            aria-label={fill(vuelo.seat, { seat, state: vuelo.states[state] })}
            style={{ "--cara": look, "--turno": i % 13, gridColumn: (i % LETTERS.length) + (i % LETTERS.length < 3 ? 1 : 2) } as CSSProperties}
            onFocus={() => setFocused(seat)}
            onClick={() => onAsk(seat)}
          >
            <span aria-hidden="true">{seat}</span>
          </button>
        );
      })}
      {Array.from({ length: ROWS }, (_, row) => (
        <i key={row} aria-hidden="true" style={{ gridArea: `${row + 1} / 4` }}>{row + 1}</i>
      ))}
    </div>
  );
}
