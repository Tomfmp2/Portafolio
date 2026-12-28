"use client";

import { useEffect, useState, type RefObject } from "react";
import { goodMoment, opened, stir } from "@/lib/calm";

/** How far below the screen a world begins to be prepared, in parts of its height. */
const AHEAD = "200%";

/**
 * True from the first good moment in which an element is about to come on screen: the heavy parts of a
 * world wait for it. The ones that somebody jumps over are not prepared until they come back to them.
 */
export function useNear(target: RefObject<HTMLElement | null>) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    let frame = 0;
    let gone = false;
    const observer = new IntersectionObserver((entries) => {
      cancelAnimationFrame(frame);
      // A busy page gets several notices at once: only the last one still holds.
      if (entries[entries.length - 1].isIntersecting) wait();
    }, { rootMargin: `${AHEAD} 0px` });
    const wait = () => {
      if (!goodMoment(el)) {
        frame = requestAnimationFrame(wait);
        return;
      }
      observer.disconnect();
      // Two worlds are never prepared at once.
      stir();
      setNear(true);
    };
    void opened.then(() => { if (!gone) observer.observe(el); });
    return () => {
      gone = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [target]);
  return near;
}
