import { inflate, type GlyphMask } from "./inflate";

export interface InflateRequest extends GlyphMask {
  id: number;
}

self.onmessage = ({ data }: MessageEvent<InflateRequest>) => {
  const glyph = inflate(data);
  postMessage({ id: data.id, glyph }, { transfer: [glyph.positions.buffer, glyph.normals.buffer, glyph.indices.buffer, glyph.discs.buffer] });
};
