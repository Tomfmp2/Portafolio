"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Reports how far a world has been scrolled, in screens: 0 when its top reaches
 * the top of the viewport, 1 one screen later. It only listens while the world
 * is on or next to the screen, and never more than once per frame. A world whose
 * end has passed is under the next one, so it no longer counts as visible, except
 * where the worlds are one below the other.
 */
export function useTravel(section: RefObject<HTMLElement | null>, onTravel: (screens: number, visible: boolean) => void) {
  const report = useRef(onTravel);
  useEffect(() => {
    report.current = onTravel;
  });

  useEffect(() => {
    const el = section.current;
    if (!el) return;
    let frame = 0;
    let visible = false;
    const read = () => {
      frame = 0;
      const stage = el.firstElementChild?.nextElementSibling ?? el;
      // A stage is as tall as the screen without the bars of the browser, unless what it holds needs more.
      const height = Math.min(stage.clientHeight || innerHeight, innerHeight);
      const { top, bottom } = el.getBoundingClientRect();
      const covered = el.offsetHeight > height + 2 ? height - 2 : 0;
      report.current(-top / height, visible && bottom > covered);
    };
    const ask = () => {
      if (visible) frame ||= requestAnimationFrame(read);
    };
    const observer = new IntersectionObserver((entries) => {
      // A busy page gets several notices at once: only the last one still holds.
      visible = entries[entries.length - 1].isIntersecting;
      read();
    });
    observer.observe(el);
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", ask);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      removeEventListener("scroll", ask);
      removeEventListener("resize", ask);
    };
  }, [section]);
}
