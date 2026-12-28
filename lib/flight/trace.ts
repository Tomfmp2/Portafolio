/** Measures the steps of a request and writes them in the standard Server-Timing header, where the browser's own tools also show them. */
export class Trace {
  private readonly steps: string[] = [];
  private last = performance.now();

  mark(step: string) {
    const now = performance.now();
    this.steps.push(`${step};dur=${(now - this.last).toFixed(3)}`);
    this.last = now;
  }

  toHeader() {
    return this.steps.join(", ");
  }
}

/** Milliseconds that a server says it spent. */
export const serverTime = (header: string | null) =>
  [...(header ?? "").matchAll(/;dur=([\d.]+)/g)].reduce((sum, [, ms]) => sum + Number(ms), 0);
