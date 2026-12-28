import { signedDistance, smoothField } from "./distance-field";

export interface Drawing {
  /** Coverage of each pixel. */
  alpha: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  /** Times it is ironed out: for outlines that will be seen much larger than they were drawn. */
  smooth?: number;
}

self.onmessage = ({ data: { alpha, width, height, smooth = 0 } }: MessageEvent<Drawing>) => {
  const field = smoothField(signedDistance(alpha, width, height), width, smooth).map((distance) => distance / height);
  postMessage(field, { transfer: [field.buffer] });
};
