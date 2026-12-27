import type { CSSProperties } from "react";
import { WORLDS, type WorldId } from "@/lib/worlds";

/**
 * The pace of the visit, in screens of scroll. A world `opens` over the last one, and `stays` from
 * that moment until the next one starts to open. Whatever can be played with holds still for about
 * a screen, so that a flick of the wheel ends on it and not past it.
 */
export const PACE = {
  aire: { opens: 0, stays: 0.9 },
  ocap: { opens: 1.1, stays: 4.4 },
  feria: { opens: 0.75, stays: 2.85 },
  api: { opens: 0.75, stays: 4.3 },
  taller: { opens: 1, stays: 5.1 },
  trayectoria: { opens: 1.1, stays: 6.3 },
  contacto: { opens: 1.9, stays: 2.4 },
} satisfies Record<WorldId, { opens: number; stays: number }>;

const svh = (screens: number) => `${Math.round(screens * 100)}svh`;

/** The same, for the style sheets: see .mundo in app/globals.css. The last world waits while the next one opens. */
export function paceOf(id: WorldId) {
  const { opens, stays } = PACE[id];
  const next = WORLDS[WORLDS.indexOf(id) + 1];
  return { "--entrada": svh(opens), "--largo": svh(stays), "--salida": svh(next ? PACE[next].opens : 0) } as CSSProperties;
}
