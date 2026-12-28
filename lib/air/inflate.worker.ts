import { inflate, type GlyphMask, type InflatedGlyph, type Skin } from "./inflate";
import { tear, type Point, type Torn } from "./tear";

/** What the page asks for: a letter full of air, or the pieces of one that may burst. */
export type Order = { id: number } & ({ mask: GlyphMask } | { skin: Skin; hole: Point });
export type Answer = { id: number } & ({ glyph: InflatedGlyph } | { torn: Torn });

const send = (answer: Answer, { positions, normals, indices }: Skin) => postMessage(answer, { transfer: [positions.buffer, normals.buffer, indices.buffer] });

self.onmessage = ({ data }: MessageEvent<Order>) => {
  const { id } = data;
  if ("mask" in data) {
    const glyph = inflate(data.mask);
    send({ id, glyph }, glyph);
  } else {
    const torn = tear(data.skin, data.hole);
    send({ id, torn }, torn.skin);
  }
};
