/** What moves in the scene: the dome that slides over the paper and the snow that it stirs. */

const FRICTION = 2.3;
const BOUNCE = 0.45;
/** Stiffness and damping of the pull towards the hand and towards its place. */
const HAND = { pull: 240, drag: 27 };
const HOME = { pull: 7, drag: 4.6 };

export interface Point { x: number; y: number }

export class Slider {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;

  /** Moves it for `dt` seconds: pulled by the hand, back to its place, or sliding free between the edges. */
  step(dt: number, goal: Point | null, held: boolean, box: { left: number; top: number; right: number; bottom: number }) {
    if (goal) {
      const { pull, drag } = held ? HAND : HOME;
      this.vx += ((goal.x - this.x) * pull - this.vx * drag) * dt;
      this.vy += ((goal.y - this.y) * pull - this.vy * drag) * dt;
    } else {
      const slow = Math.exp(-FRICTION * dt);
      this.vx *= slow;
      this.vy *= slow;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (this.x < box.left || this.x > box.right) {
      this.x = Math.min(box.right, Math.max(box.left, this.x));
      this.vx *= -BOUNCE;
    }
    if (this.y < box.top || this.y > box.bottom) {
      this.y = Math.min(box.bottom, Math.max(box.top, this.y));
      this.vy *= -BOUNCE;
    }
  }
}

const FLAKES = 150;
const RIM = 0.97;

/** Snow in a liquid. Lengths are radii of the dome. */
export class Snow {
  /** x, y, depth and size of each flake. */
  readonly flakes = new Float32Array(FLAKES * 4);
  private flowX = 0;
  private flowY = 0;
  private spin = 0;
  private time = 0;

  constructor() {
    for (let i = 0; i < FLAKES; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * RIM;
      this.flakes.set([Math.cos(angle) * r, Math.sin(angle) * r, Math.random(), 0.007 + 0.017 * Math.random() ** 3], i * 4);
    }
  }

  /** `dx` and `dy` say how much the speed of the dome has changed: the liquid stays behind. */
  step(dt: number, dx: number, dy: number) {
    this.time += dt;
    this.flowX = (this.flowX - dx * 0.8) * Math.exp(-1.1 * dt);
    this.flowY = (this.flowY - dy * 0.8) * Math.exp(-1.1 * dt);
    const speed = Math.hypot(this.flowX, this.flowY);
    if (speed > 4) {
      this.flowX *= 4 / speed;
      this.flowY *= 4 / speed;
    }
    this.spin = (this.spin + (dx - dy) * 0.25) * Math.exp(-0.7 * dt);

    const { flakes } = this;
    for (let i = 0; i < flakes.length; i += 4) {
      const x = flakes[i];
      const y = flakes[i + 1];
      const size = flakes[i + 3];
      const inner = 1 - x * x - y * y;
      // Inside a closed dome the stream comes back along the walls: two whirls that never cross the glass.
      const turn = this.flowX * y - this.flowY * x;
      const u = inner * this.flowX - 2 * y * turn - this.spin * y * inner;
      const v = inner * this.flowY + 2 * x * turn + this.spin * x * inner;
      const sway = Math.sin(this.time * (0.5 + size * 40) + i) * 0.035;
      flakes[i] = x + (u + sway) * dt;
      flakes[i + 1] = y + (v + 0.05 + size * 7) * dt;
      const r = Math.hypot(flakes[i], flakes[i + 1]);
      // What reaches the bottom starts again at the top, where it cannot be seen yet.
      if (r > RIM) {
        const back = flakes[i + 1] > 0 ? -1 : 1;
        flakes[i] *= RIM / r;
        flakes[i + 1] *= (back * RIM) / r;
      }
    }
  }
}
