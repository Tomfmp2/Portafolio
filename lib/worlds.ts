/** The worlds of the site, in the order they are visited. Copy lives in lib/content.ts. */
export const WORLDS = ["aire", "ocap", "feria", "api", "programas", "trayectoria", "contacto"] as const;

export type WorldId = (typeof WORLDS)[number];
