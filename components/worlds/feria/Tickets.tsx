"use client";

import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import css from "./tickets.module.css";

interface Props {
  label: string;
  tear: string;
  tickets: { title: string; text: string }[];
}

const TEAR_DISTANCE = 80;
const FALL_MS = 620;

/** A pad of raffle tickets. The one on top is torn off (dragged, tapped or with the button) to read the next. */
export default function Tickets({ label, tear, tickets }: Props) {
  const [top, setTop] = useState(0);
  const [falling, setFalling] = useState<number | null>(null);
  const grip = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const tearOff = (ticket: HTMLElement | null, dx = 60, dy = 0) => {
    if (falling !== null) return;
    ticket?.style.setProperty("--tiro-x", `${dx}px`);
    ticket?.style.setProperty("--tiro-y", `${dy}px`);
    setFalling(top);
    setTimeout(() => {
      setTop((now) => (now + 1) % tickets.length);
      setFalling(null);
    }, FALL_MS);
  };

  const down = (event: PointerEvent<HTMLLIElement>) => {
    grip.current = { x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLLIElement>) => {
    if (!grip.current) return;
    const dx = event.clientX - grip.current.x;
    const dy = event.clientY - grip.current.y;
    if (Math.hypot(dx, dy) > 6) grip.current.moved = true;
    event.currentTarget.style.setProperty("--dx", `${dx}px`);
    event.currentTarget.style.setProperty("--dy", `${dy}px`);
  };
  const up = (event: PointerEvent<HTMLLIElement>) => {
    const ticket = event.currentTarget;
    const start = grip.current;
    grip.current = null;
    ticket.style.removeProperty("--dx");
    ticket.style.removeProperty("--dy");
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved || Math.hypot(dx, dy) > TEAR_DISTANCE) tearOff(ticket, start.moved ? dx : 60, start.moved ? dy : 0);
  };

  return (
    <div className={css.taco}>
      <ol aria-label={label}>
        {tickets.map(({ title, text }, i) => {
          const place = (i - top + tickets.length) % tickets.length;
          const first = place === 0;
          return (
            <li
              key={title}
              className={css.boleta}
              style={{ "--puesto": place } as CSSProperties}
              data-color={i % 5}
              data-cae={falling === i || undefined}
              onPointerDown={first ? down : undefined}
              onPointerMove={first ? move : undefined}
              onPointerUp={first ? up : undefined}
              onPointerCancel={first ? up : undefined}
            >
              <span className={css.talon} aria-hidden="true">N.º {String(4271 + i * 113)}</span>
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={(event) => tearOff(event.currentTarget.parentElement?.querySelectorAll("li")[top] ?? null)}>{tear}</button>
    </div>
  );
}
