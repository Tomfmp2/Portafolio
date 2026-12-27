/** The steps of a booking, in the order in which the server takes them. */
export const STEPS = ["limit", "data", "cabin", "claim", "pass"] as const;

export type Step = (typeof STEPS)[number];
export type Timing = { step: Step; ms: number };

/** Measures the steps and writes them in the standard Server-Timing header, where the browser's own tools also show them. */
export class Trace {
  private readonly timings: Timing[] = [];
  private last = performance.now();

  mark(step: Step) {
    const now = performance.now();
    this.timings.push({ step, ms: now - this.last });
    this.last = now;
  }

  toHeader() {
    return this.timings.map(({ step, ms }) => `${step};dur=${ms.toFixed(3)}`).join(", ");
  }
}

export function readTrace(header: string | null): Timing[] {
  return (header ?? "").split(",").flatMap((part) => {
    const [name, duration] = part.trim().split(";dur=");
    const step = STEPS.find((known) => known === name);
    return step && duration ? [{ step, ms: Number(duration) }] : [];
  });
}
