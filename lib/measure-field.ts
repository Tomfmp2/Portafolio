import { fieldOf, type Drawing } from "./distance-field";
import { Helper } from "./helper";

/** How much of each pixel is covered by what was painted on a transparent canvas. */
export function coverageOf(pen: CanvasRenderingContext2D): Drawing {
  const { width, height } = pen.canvas;
  const { data } = pen.getImageData(0, 0, width, height);
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  return { alpha, width, height };
}

let helper: Helper<Drawing, Float32Array<ArrayBuffer>> | null = null;

/** The distances of a drawing, measured away from the page by one worker that everyone shares. */
export function measureField(drawing: Drawing) {
  helper ??= new Helper(new Worker(new URL("./distance-field.worker.ts", import.meta.url), { type: "module" }), fieldOf);
  return helper.ask(drawing, [drawing.alpha.buffer]);
}
