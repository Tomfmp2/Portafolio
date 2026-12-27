import { signedDistance } from "./distance-field";

export interface Drawing {
  /** Coverage of each pixel. */
  alpha: Uint8Array;
  width: number;
  height: number;
}

self.onmessage = ({ data: { alpha, width, height } }: MessageEvent<Drawing>) => {
  const field = signedDistance(alpha, width, height);
  postMessage(field, { transfer: [field.buffer] });
};
