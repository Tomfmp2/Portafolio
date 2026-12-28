import { inflate, type GlyphMask, type InflatedGlyph, type Skin } from "./inflate";
import { tear, type Point, type Torn } from "./tear";

/** What is asked for: a letter full of air, or the pieces of one that may burst. */
export type Order = { mask: GlyphMask } | { skin: Skin; hole: Point };
export type Answer = { glyph: InflatedGlyph } | { torn: Torn };

export function work(order: Order): Answer {
  return "mask" in order ? { glyph: inflate(order.mask) } : { torn: tear(order.skin, order.hole) };
}

export function buffersOf(answer: Answer) {
  const { positions, normals, indices } = "glyph" in answer ? answer.glyph : answer.torn.skin;
  return [positions.buffer, normals.buffer, indices.buffer];
}
