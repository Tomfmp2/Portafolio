"use client";

import { useEffect, useRef } from "react";
import { screenOf } from "@/lib/screen";
import css from "./hand.module.css";

/** Milliseconds that the hint is over a thing where there is no pointer to go with. */
const SAID_MS = 4200;
/**
 * On a touch screen it is said over the middle of the thing, or at the part of its height that the thing asks for. One that says "no"
 * already has a label. What fills the stage goes on under the bars of the browser, and that part does not count.
 */
const spotOf = (thing: HTMLElement) => {
  const { left, top, width, height } = thing.getBoundingClientRect();
  const world = thing.closest("section");
  const seen = world ? Math.min(height, screenOf(world).clear) : height;
  return { x: left + width / 2, y: top + seen * Number(thing.dataset.manoAlto ?? 0.5), width };
};
/** With less room than this at its right, in pixels, it goes to the left of the pointer. */
const ROOM = 260;
/** Brightness of an ink, from 0 to 255, over which what is written on it has to be dark. */
const LIGHT_INK = 128;

const partsOf = (colour: string) => colour.match(/[\d.]+/g)?.map(Number) ?? [];
const isLight = (colour: string) => {
  const [r = 0, g = 0, b = 0] = partsOf(colour);
  return r * 0.3 + g * 0.6 + b * 0.1 > LIGHT_INK;
};

/** A field may hide its own letters, when something else draws them: then its ink is the one of what is around it. */
function inkOf(thing: HTMLElement): string {
  const { color } = getComputedStyle(thing);
  return partsOf(color)[3] === 0 && thing.parentElement ? inkOf(thing.parentElement) : color;
}

/**
 * Says what can be done with the thing under the pointer, until it has been done. Things say it
 * themselves, in their data-mano, and stop saying it when the visitor already knows; an empty one
 * keeps quiet over what is inside. On a touch screen it is said once over each thing, when the
 * page comes to rest.
 */
export default function Hand() {
  const tag = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const el = tag.current;
    if (!el) return;
    const mouse = { x: -1, y: -1, busy: false };
    const told = new Set<string>();
    let frame = 0;
    let timer = 0;

    const hush = () => {
      delete el.dataset.dice;
    };
    const say = (thing: HTMLElement, text: string) => {
      const color = inkOf(thing);
      if (el.textContent !== text) el.textContent = text;
      el.style.fontFamily = getComputedStyle(thing).fontFamily;
      el.style.setProperty("--tinta-mano", color);
      el.style.setProperty("--papel-mano", isLight(color) ? "#141414" : "#fff");
      el.dataset.dice = "";
    };
    const place = (x: number, y: number) => {
      el.style.setProperty("--x", `${x}px`);
      el.style.setProperty("--y", `${y}px`);
    };

    /** The page moves and things change under a pointer that is still. */
    const look = () => {
      frame = 0;
      if (mouse.x < 0) return;
      const thing = document.elementFromPoint(mouse.x, mouse.y)?.closest<HTMLElement>("[data-mano]");
      const text = thing?.dataset.mano;
      if (!thing || !text || mouse.busy) return hush();
      say(thing, text);
      el.dataset.lado = innerWidth - mouse.x < ROOM ? "izquierda" : "derecha";
      place(mouse.x, mouse.y);
    };
    const ask = () => { frame ||= requestAnimationFrame(look); };
    /** What was said over a thing does not follow the visitor to the next one. */
    const scrolled = () => {
      if (mouse.x < 0) hush();
      else ask();
    };
    const move = ({ pointerType, clientX, clientY, buttons }: PointerEvent) => {
      if (pointerType !== "mouse") return;
      delete el.dataset.dedo;
      Object.assign(mouse, { x: clientX, y: clientY, busy: buttons > 0 });
      ask();
    };
    const out = () => {
      mouse.x = -1;
      hush();
    };

    /** Without a pointer: over the first thing on screen that has something new to say. */
    const rest = () => {
      if (mouse.x >= 0 || !matchMedia("(pointer: coarse)").matches) return;
      const thing = [...document.querySelectorAll<HTMLElement>("[data-mano]")].find((one) => {
        const { x, y, width } = spotOf(one);
        const text = one.dataset.mano;
        // It would hide a thing that is smaller than what it says.
        return text && one.dataset.manoAlto !== "no" && !told.has(text) && width > ROOM && document.elementFromPoint(x, y)?.closest("[data-mano]") === one;
      });
      if (!thing?.dataset.mano) return;
      const { x, y } = spotOf(thing);
      told.add(thing.dataset.mano);
      el.dataset.dedo = "";
      place(x, y);
      say(thing, thing.dataset.mano);
      clearTimeout(timer);
      timer = window.setTimeout(hush, SAID_MS);
    };

    const watcher = new MutationObserver(() => {
      ask();
      rest();
    });
    watcher.observe(document.body, { subtree: true, attributeFilter: ["data-mano"] });
    const events = ["pointermove", "pointerdown", "pointerup"] as const;
    events.forEach((event) => addEventListener(event, move, { passive: true }));
    addEventListener("scroll", scrolled, { passive: true });
    addEventListener("scrollend", rest);
    document.documentElement.addEventListener("pointerleave", out);
    return () => {
      watcher.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      events.forEach((event) => removeEventListener(event, move));
      removeEventListener("scroll", scrolled);
      removeEventListener("scrollend", rest);
      document.documentElement.removeEventListener("pointerleave", out);
    };
  }, []);

  return <p ref={tag} className={css.mano} aria-hidden="true" />;
}
