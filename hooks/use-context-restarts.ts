"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * The browser can take the graphics card away from a canvas at any time: a phone
 * that sleeps, a driver that restarts. This number grows each time it gives it back,
 * and everything drawn there has to be built again.
 */
export function useContextRestarts(canvas: RefObject<HTMLCanvasElement | null>, onLost?: () => void) {
  const [restarts, setRestarts] = useState(0);
  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const lost = (event: Event) => {
      event.preventDefault();
      // What is left of the canvas is a white sheet with a broken picture.
      surface.style.visibility = "hidden";
      onLost?.();
    };
    const restored = () => {
      surface.style.visibility = "";
      setRestarts((count) => count + 1);
    };
    surface.addEventListener("webglcontextlost", lost);
    surface.addEventListener("webglcontextrestored", restored);
    return () => {
      surface.removeEventListener("webglcontextlost", lost);
      surface.removeEventListener("webglcontextrestored", restored);
    };
  }, [canvas, onLost]);
  return restarts;
}
