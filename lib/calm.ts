/** Milliseconds without anything moving after which the page is calm. */
const QUIET = 240;
/** Milliseconds that the rest of the page waits for its cover, at most. */
const OPENING = 6000;
/** Screens before a world begins to open from which it cannot wait any longer. */
const CLOSE = 1.5;
/** Milliseconds that the rest let pass the world that is on screen. */
const COURTESY = 100;

let busy = Infinity;
let wanted = -COURTESY;
let release = () => {};

/** When the page is open: its cover has all that it needs, or somebody has gone past it. */
export const opened = new Promise<void>((resolve) => { release = resolve; });

/** Until then, nothing that is further down is downloaded or prepared: it would only delay the cover. */
export function openPage() {
  if (busy < Infinity) return;
  busy = performance.now() + QUIET;
  release();
}

/** Something is moving that nobody should see stop. */
export function stir() {
  busy = Math.max(busy, performance.now() + QUIET);
}

/**
 * While a world is being prepared the graphics card draws nothing else, and whatever moves on screen
 * stops for a moment. So it waits for the page to be calm, unless somebody is already on their way to it.
 * The one that is on screen never waits, and goes before any other.
 */
export function goodMoment(world: Element) {
  const now = performance.now();
  if (world.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2))) {
    wanted = now;
    return true;
  }
  if (now - wanted < COURTESY) return false;
  if (now > busy) return true;
  const { top, bottom } = world.getBoundingClientRect();
  return scrollY > 0 && top < innerHeight * CLOSE && bottom > 0;
}

if (typeof window !== "undefined") {
  for (const type of ["scroll", "pointermove", "pointerdown", "keydown"]) addEventListener(type, stir, { passive: true, capture: true });
  addEventListener("scroll", openPage, { passive: true, once: true });
  setTimeout(openPage, scrollY > 0 ? 0 : OPENING);
}
