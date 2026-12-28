/**
 * Calls `draw` on every frame until it is told to stop. If something in it fails, a shader that
 * this driver rejects or a file that did not arrive, it stops by itself and lets the page know.
 */
export function everyFrame(draw: (now: number) => void, failed: () => void) {
  let frame = 0;
  const next = (now: number) => {
    frame = requestAnimationFrame(next);
    try {
      draw(now);
    } catch (error) {
      cancelAnimationFrame(frame);
      console.error(error);
      failed();
    }
  };
  frame = requestAnimationFrame(next);
  return () => cancelAnimationFrame(frame);
}
