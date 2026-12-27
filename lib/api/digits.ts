/** Digits in each row of the sheet. */
export const ROW = 5;
const DIGITS = 10;
/** Widths that a variable font can be asked for in a canvas. */
const STRETCHES = ["ultra-condensed", "extra-condensed", "condensed", "semi-condensed", "normal", "semi-expanded", "expanded", "extra-expanded"];

/** Picks the width of the font that is closest to the shape of the digits, and says how much one measures at that size. */
function fit(pen: CanvasRenderingContext2D, family: string, shape: number) {
  const sizes = STRETCHES.map((stretch) => {
    const font = `900 ${stretch} 200px ${family}`;
    pen.font = font;
    const zero = pen.measureText("0");
    const one = pen.measureText("1");
    return { font, width: zero.actualBoundingBoxLeft + zero.actualBoundingBoxRight, height: one.actualBoundingBoxAscent + one.actualBoundingBoxDescent };
  });
  const best = sizes.reduce((a, b) => (Math.abs(b.width / b.height - shape) < Math.abs(a.width / a.height - shape) ? b : a));
  pen.font = best.font;
  return best;
}

/**
 * Paints the ten digits in two rows from `top`, each one stretched to `width` by `height` in the middle of its cell.
 * They are drawn as if they were going to be seen with the proportions of `shape`.
 */
export function paintDigits(pen: CanvasRenderingContext2D, family: string, cell: { width: number; height: number }, { width, height, shape = width / height }: { width: number; height: number; shape?: number }, top = 0) {
  const type = fit(pen, family, shape);
  const scale = height / type.height;
  for (let value = 0; value < DIGITS; value++) {
    const bounds = pen.measureText(String(value));
    pen.save();
    pen.translate((value % ROW) * cell.width + cell.width / 2, top + Math.floor(value / ROW) * cell.height + cell.height / 2 + height / 2);
    pen.scale(width / type.width, scale);
    pen.fillText(String(value), (bounds.actualBoundingBoxLeft - bounds.actualBoundingBoxRight) / 2, 0);
    pen.restore();
  }
}
