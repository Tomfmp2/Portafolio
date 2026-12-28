"use client";

import { useEffect } from "react";
import { opened } from "@/lib/calm";

/** Marks the root when the page is open: from then on, the worlds further down ask for their letters (app/globals.css). */
export function useOpening() {
  useEffect(() => {
    void opened.then(() => { document.documentElement.dataset.abierta = ""; });
  }, []);
}
