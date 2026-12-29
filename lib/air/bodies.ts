/**
 * A tiny 2D solver for soft, compound-disc bodies (position based dynamics with
 * compliant contacts). It exists because the letters only need three things:
 * go back home on a spring, push each other without overlapping, and be thrown.
 */

export interface Disc {
  x: number;
  y: number;
  r: number;
}

export interface Body {
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  spin: number;
  home: { x: number; y: number; angle: number };
  /** Local discs at scale 1, in px. */
  discs: Disc[];
  /** Radius that contains every disc, at scale 1. */
  bound: number;
  /** Current size of the collision shape: grows while the letter fills with air. */
  scale: number;
  mass: number;
  /** Constant push while a letter flies away losing its air. */
  thrust: number;
  /** It goes through the others: on its way to its place there may be no room between them. */
  passing: boolean;
  /** How squeezed it is against its neighbours, for the drawing. */
  squeeze: { x: number; y: number };
}

export interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Hold {
  body: Body;
  /** Where it was grabbed, in the body's own axes at scale 1. */
  local: { x: number; y: number };
  target: { x: number; y: number };
}

const SUBSTEPS = 5;
const HOME_PULL = 62;
const HOME_DAMPING = 5.4;
const TURN_PULL = 74;
const TURN_DAMPING = 6.2;
const AIR_DRAG = 0.55;
const GRAVITY = 2300;
/** Softness of a contact: balloons give way before they bounce. */
const COMPLIANCE = 0.0000009;
const HOLD_COMPLIANCE = 0.0000025;

interface Previous {
  x: number;
  y: number;
  angle: number;
}

export class Bodies {
  list: Body[] = [];
  holds = new Map<number, Hold>();
  /** Loose letters forget their place and fall inside the bounds. */
  loose = false;
  gravity = { x: 0, y: 1 };
  bounds: Bounds = { left: 0, right: 0, top: 0, bottom: 0 };

  private previous: Previous[] = [];

  step(dt: number) {
    const h = Math.min(dt, 1 / 30) / SUBSTEPS;
    for (const body of this.list) body.squeeze = { x: 0, y: 0 };
    for (let i = 0; i < SUBSTEPS; i++) this.substep(h);
  }

  /** Is everything at rest? Then there is nothing to draw again. */
  get still() {
    return this.holds.size === 0 && this.list.every((b) => Math.abs(b.vx) + Math.abs(b.vy) < 1.5 && Math.abs(b.spin) < 0.01);
  }

  private substep(h: number) {
    const { list, previous } = this;
    list.forEach((body, i) => {
      let ax = 0;
      let ay = 0;
      let turn = 0;
      if (body.thrust > 0) {
        ax = Math.sin(-body.angle) * -body.thrust;
        ay = -Math.cos(body.angle) * body.thrust;
      } else if (this.loose) {
        ax = this.gravity.x * GRAVITY;
        ay = this.gravity.y * GRAVITY;
      } else {
        ax = (body.home.x - body.x) * HOME_PULL - body.vx * HOME_DAMPING;
        ay = (body.home.y - body.y) * HOME_PULL - body.vy * HOME_DAMPING;
        turn = (body.home.angle - body.angle) * TURN_PULL - body.spin * TURN_DAMPING;
      }
      const drag = Math.exp(-AIR_DRAG * h);
      body.vx = (body.vx + ax * h) * drag;
      body.vy = (body.vy + ay * h) * drag;
      body.spin = (body.spin + turn * h) * drag;
      const before = (previous[i] ??= { x: 0, y: 0, angle: 0 });
      before.x = body.x;
      before.y = body.y;
      before.angle = body.angle;
      body.x += body.vx * h;
      body.y += body.vy * h;
      body.angle += body.spin * h;
    });
    this.holds.forEach((hold) => this.pullTo(hold, h));
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) this.collide(list[a], list[b], h);
    if (this.loose) for (const body of list) this.contain(body);
    list.forEach((body, i) => {
      const before = previous[i];
      body.vx = (body.x - before.x) / h;
      body.vy = (body.y - before.y) / h;
      body.spin = (body.angle - before.angle) / h;
    });
  }

  private pullTo({ body, local, target }: Hold, h: number) {
    const cos = Math.cos(body.angle) * body.scale;
    const sin = Math.sin(body.angle) * body.scale;
    const rx = local.x * cos - local.y * sin;
    const ry = local.x * sin + local.y * cos;
    const dx = target.x - body.x - rx;
    const dy = target.y - body.y - ry;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.01) return;
    const nx = dx / distance;
    const ny = dy / distance;
    const arm = rx * ny - ry * nx;
    const inverseMass = 1 / body.mass;
    const inverseInertia = inverseMass / (body.bound * body.bound * 0.4);
    const push = distance / (inverseMass + arm * arm * inverseInertia + HOLD_COMPLIANCE / (h * h));
    body.x += nx * push * inverseMass;
    body.y += ny * push * inverseMass;
    body.angle += arm * push * inverseInertia;
  }

  private collide(a: Body, b: Body, h: number) {
    if (a.passing || b.passing) return;
    const reach = a.bound * a.scale + b.bound * b.scale;
    if (Math.abs(a.x - b.x) > reach || Math.abs(a.y - b.y) > reach) return;
    const ca = Math.cos(a.angle) * a.scale;
    const sa = Math.sin(a.angle) * a.scale;
    const cb = Math.cos(b.angle) * b.scale;
    const sb = Math.sin(b.angle) * b.scale;
    const inverseA = 1 / a.mass;
    const inverseB = 1 / b.mass;
    const inertiaA = inverseA / (a.bound * a.bound * 0.4);
    const inertiaB = inverseB / (b.bound * b.bound * 0.4);
    for (const da of a.discs) {
      const ax = da.x * ca - da.y * sa;
      const ay = da.x * sa + da.y * ca;
      for (const db of b.discs) {
        const bx = db.x * cb - db.y * sb;
        const by = db.x * sb + db.y * cb;
        const dx = b.x + bx - a.x - ax;
        const dy = b.y + by - a.y - ay;
        const touch = da.r * a.scale + db.r * b.scale;
        const squared = dx * dx + dy * dy;
        if (squared >= touch * touch || squared < 1e-6) continue;
        const distance = Math.sqrt(squared);
        const nx = dx / distance;
        const ny = dy / distance;
        const armA = ax * ny - ay * nx;
        const armB = bx * ny - by * nx;
        const overlap = touch - distance;
        const push = overlap / (inverseA + inverseB + armA * armA * inertiaA + armB * armB * inertiaB + COMPLIANCE / (h * h));
        a.x -= nx * push * inverseA;
        a.y -= ny * push * inverseA;
        a.angle -= armA * push * inertiaA;
        b.x += nx * push * inverseB;
        b.y += ny * push * inverseB;
        b.angle += armB * push * inertiaB;
        a.squeeze.x += Math.abs(nx) * overlap;
        a.squeeze.y += Math.abs(ny) * overlap;
        b.squeeze.x += Math.abs(nx) * overlap;
        b.squeeze.y += Math.abs(ny) * overlap;
      }
    }
  }

  private contain(body: Body) {
    const { left, right, top, bottom } = this.bounds;
    const cos = Math.cos(body.angle) * body.scale;
    const sin = Math.sin(body.angle) * body.scale;
    const inverseMass = 1 / body.mass;
    const inverseInertia = inverseMass / (body.bound * body.bound * 0.4);
    for (const disc of body.discs) {
      const rx = disc.x * cos - disc.y * sin;
      const ry = disc.x * sin + disc.y * cos;
      const r = disc.r * body.scale;
      const x = body.x + rx;
      const y = body.y + ry;
      const fixes = [
        [left + r - x, 1, 0],
        [x + r - right, -1, 0],
        [top + r - y, 0, 1],
        [y + r - bottom, 0, -1],
      ] as const;
      for (const [depth, nx, ny] of fixes) {
        if (depth <= 0) continue;
        const arm = rx * ny - ry * nx;
        const push = (depth * 0.6) / (inverseMass + arm * arm * inverseInertia);
        body.x += nx * push * inverseMass;
        body.y += ny * push * inverseMass;
        body.angle += arm * push * inverseInertia;
        body.squeeze.x += Math.abs(nx) * depth;
        body.squeeze.y += Math.abs(ny) * depth;
      }
    }
  }

  /** Topmost body whose shape contains the point, with the point in its own axes. */
  at(x: number, y: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const body = this.list[i];
      const dx = x - body.x;
      const dy = y - body.y;
      const cos = Math.cos(body.angle) / body.scale;
      const sin = Math.sin(body.angle) / body.scale;
      const local = { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
      if (body.discs.some((d) => (d.x - local.x) ** 2 + (d.y - local.y) ** 2 < (d.r * 1.12) ** 2)) return { body, local };
    }
    return null;
  }
}
