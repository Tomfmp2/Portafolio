/**
 * The window that lights the crystal ball. The picture of its light, public/feria/luz.webp,
 * reaches this many radii, and its white stands for `top` times the light of the paper.
 * Change these numbers and tools/vidrio/luz.mjs has to bake it again.
 */
export const LIGHT = {
  window: [-0.53, -0.61, 0.59],
  reach: 3,
  top: 14,
} as const;
