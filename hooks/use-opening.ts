"use client";

import { useEffect } from "react";
import { opened } from "@/lib/calm";

const frame = () => new Promise(requestAnimationFrame);

/**
 * Marks the root when the page is open: the worlds further down ask then for their letters (app/globals.css). First the
 * next one, and when it has them, the others.
 */
export function useOpening() {
  useEffect(() => {
    const { dataset } = document.documentElement;
    void opened.then(async () => {
      dataset.abierta = "";
      // They are not asked for until something is printed with them.
      await frame();
      await frame();
      await document.fonts.ready;
      dataset.abierta = "del todo";
    });
  }, []);
}
