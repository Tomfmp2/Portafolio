/** The spring of a sheet of metal that was just hit. */
const METAL = { pull: 46, damping: 0.3 };
/** How far it stands out in the instant of the blow. */
const BLOW = 1.5;
/** How fast it is flattened again, per second. */
const FLATTEN = 26;
const STEP = 1 / 240;

/** One place of the plate, where a letter can be stamped, hammered flat and stamped again. */
export class Die {
  /** What it has, or null when it is flat. */
  mark: string | null = null;
  height = 0;
  private speed = 0;
  private flat = true;

  get still() {
    return this.flat ? this.height < 1e-3 : Math.abs(this.height - 1) < 1e-3 && Math.abs(this.speed) < 1e-2;
  }

  /** How much of the ink is on. */
  get ink() {
    return Math.min(1, this.height * 1.6);
  }

  stamp(mark: string) {
    this.mark = mark;
    this.height = BLOW;
    this.speed = 0;
    this.flat = false;
  }

  /** As it ends up, with no blow. */
  set(mark: string | null) {
    this.mark = mark;
    this.height = mark ? 1 : 0;
    this.speed = 0;
    this.flat = !mark;
  }

  flatten() {
    this.flat = true;
  }

  advance(seconds: number) {
    if (this.flat) {
      this.height *= Math.exp(-FLATTEN * seconds);
      if (this.height < 1e-3) this.mark = null;
      return;
    }
    for (let left = seconds; left > 0; left -= STEP) {
      const dt = Math.min(left, STEP);
      this.speed += (METAL.pull ** 2 * (1 - this.height) - 2 * METAL.damping * METAL.pull * this.speed) * dt;
      this.height += this.speed * dt;
    }
  }
}
