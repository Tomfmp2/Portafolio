"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { useLanguage } from "@/hooks/use-language";
import { WORLDS, type WorldId } from "@/lib/worlds";
import Shape from "./Shape";
import css from "./rail.module.css";

const reach = () => Math.max(1, document.documentElement.scrollHeight - innerHeight);

/**
 * The scrollbar of the site, drawn as part of it: a line with the silhouette of
 * each world at the height where that world really starts, and a ring that marks
 * where the visitor is. The ring can be dragged and the silhouettes are links.
 */
export default function Rail({ current }: { current: WorldId }) {
  const { t } = useLanguage();
  const line = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const [stops, setStops] = useState<Partial<Record<WorldId, number>>>({});
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const measure = () => {
      const found = WORLDS.flatMap((id) => {
        const anchor = document.getElementById(id);
        return anchor ? [[id, Math.min(1, (anchor.getBoundingClientRect().top + scrollY) / reach())] as const] : [];
      });
      setStops(Object.fromEntries(found));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, []);

  // Where scroll timelines exist the ring moves without JavaScript.
  useEffect(() => {
    if (CSS.supports("animation-timeline: scroll()")) return;
    const follow = () => ring.current?.style.setProperty("--avance", String(scrollY / reach()));
    follow();
    addEventListener("scroll", follow, { passive: true });
    return () => removeEventListener("scroll", follow);
  }, []);

  const drag = (event: PointerEvent) => {
    const box = line.current?.getBoundingClientRect();
    if (!box) return;
    const at = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    scrollTo({ top: at * reach(), behavior: "instant" });
  };

  return (
    <nav className={css.riel} aria-label={t.shell.nav}>
      <div
        ref={line}
        className={css.linea}
        data-arrastrando={dragging || undefined}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          event.preventDefault();
          setDragging(true);
          drag(event);
        }}
        onPointerMove={(event) => dragging && drag(event)}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
      >
        <div ref={ring} className={css.argolla} />
      </div>
      <ul>
        {WORLDS.map((id) => stops[id] !== undefined && (
          <li key={id} style={{ "--sitio": stops[id] } as CSSProperties}>
            <a href={`#${id}`} aria-current={id === current ? "true" : undefined}>
              <Shape world={id} />
              <span>{t.shell.worlds[id]}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
