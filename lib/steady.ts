/** Milliseconds over which a frame has come late, and over which it was not the drawing: the page was busy, or hidden. */
const LATE = 23;
const HICCUP = 120;
/** Frames that are looked at each time, how many of them may be late, and what is given up then. */
const WINDOW = 24;
const TOLERATED = 9;
const LESS = 0.84;
const LEAST = 0.6;

/**
 * Keeps things moving smoothly on a computer that cannot keep up: what moves may have fewer
 * pixels, as nobody can tell while it moves, and what is still gets all of them back.
 */
export class Steady {
  /** Part of the pixels of each side that a moving picture can afford. */
  share = 1;
  private frames = 0;
  private late = 0;

  /** Milliseconds since the last frame, while something moves. */
  frame(ms: number) {
    if (ms > HICCUP) return;
    this.frames++;
    if (ms > LATE) this.late++;
    if (this.frames < WINDOW) return;
    if (this.late > TOLERATED) this.share = Math.max(LEAST, this.share * LESS);
    this.frames = this.late = 0;
  }
}
