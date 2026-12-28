import type { Order } from "./cloud";

/** Works out the clouds away from the page, one after the other. */
export class Solver {
  private readonly worker = new Worker(new URL("./cloud.worker.ts", import.meta.url), { type: "module" });
  /** Those who asked and have no answer yet. The worker answers in the same order. */
  private readonly waiting: ((cloud: Float32Array) => void)[] = [];

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<Float32Array>) => this.waiting.shift()?.(data);
  }

  solve(order: Order) {
    this.worker.postMessage(order, order.drawings.map(({ buffer }) => buffer));
    return new Promise<Float32Array>((resolve) => this.waiting.push(resolve));
  }

  dispose() {
    this.worker.terminate();
  }
}
