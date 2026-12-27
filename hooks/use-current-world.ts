"use client";

import { useEffect, useState } from "react";
import { WORLDS, type WorldId } from "@/lib/worlds";

/** The world the visitor is in. Stages overlap while one covers the other: the last to arrive wins. */
export function useCurrentWorld() {
  const [current, setCurrent] = useState<WorldId>("aire");

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const arrived = WORLDS.filter((id) => {
        const anchor = document.getElementById(id);
        return anchor && anchor.getBoundingClientRect().top <= innerHeight * 0.3;
      });
      setCurrent(arrived.at(-1) ?? "aire");
    };
    const ask = () => { frame ||= requestAnimationFrame(read); };
    read();
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", ask);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", ask);
      removeEventListener("resize", ask);
    };
  }, []);

  return current;
}
