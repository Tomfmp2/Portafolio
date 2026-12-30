/** One face of a drum. With two digits it is split in halves, each with a colour of its own. */
export interface Face {
  digit: number | null;
  paper: string;
  below?: { digit: number; paper: string };
}

/** Faces per second while it waits for the answer, and seconds that it takes to get there. */
const CRUISE = 17;
const SPIN_UP = 0.1;
/** Faces left when the brake grabs it. The new digit is still out of sight. */
const BRAKING = 2.2;
/** The spring of the brake: it goes past its face a little and comes back, like a machine with weight. */
const SPRING = { pull: 9, damping: 0.8 };
/** How fast it follows the hand that pulls it. */
const FOLLOW = 14;
const STEP = 1 / 240;

/**
 * A drum of digits. It counts its turn in faces: at a whole number that face is in
 * front, and turning forward brings the next ones down from above.
 */
export class Reel {
  private turn = 0;
  private speed = 0;
  private state: "still" | "waiting" | "landing" = "still";
  private shown: Face;
  private next: Face;
  private goal = 0;
  /** Faces that are still in sight below the one in front when it stops. There can be nothing on them. */
  below = 1;
  /** Where the hand of the visitor holds it, in faces. */
  private held = 0;
  private lean = 0;

  constructor(face: Face) {
    this.shown = face;
    this.next = face;
  }

  get position() {
    return this.turn + this.lean;
  }

  /** Faces it turns in a second. */
  get pace() {
    return this.speed;
  }

  get still() {
    return this.state === "still" && Math.abs(this.held - this.lean) < 1e-4;
  }

  /** Faces between its label and the front. */
  get offset() {
    return this.position - (this.state === "landing" ? this.goal : 0);
  }

  hold(faces: number) {
    this.held = faces;
  }

  /** Lets it run until there is an answer. It can be asked again while it is still stopping. */
  start() {
    if (this.state === "landing") {
      this.turn -= this.goal;
      this.shown = this.next;
    }
    this.state = "waiting";
    this.held = 0;
  }

  /** Stops on this face as soon as it can. */
  land(face: Face) {
    this.next = face;
    this.goal = Math.ceil(this.turn + BRAKING) + this.below - 1;
    this.state = "landing";
  }

  /** Shows a face with no movement at all. */
  show(face: Face) {
    this.shown = this.next = face;
    this.turn = this.speed = this.goal = 0;
    this.state = "still";
  }

  advance(seconds: number) {
    this.lean += (this.held - this.lean) * (1 - Math.exp(-FOLLOW * seconds));
    if (this.state === "still") return;
    for (let left = seconds; left > 0; left -= STEP) {
      const dt = Math.min(left, STEP);
      const missing = this.goal - this.turn;
      if (this.state === "landing" && (missing <= BRAKING || this.speed < CRUISE * 0.5)) this.speed += (SPRING.pull ** 2 * missing - 2 * SPRING.damping * SPRING.pull * this.speed) * dt;
      else this.speed += (CRUISE - this.speed) * (1 - Math.exp(-dt / SPIN_UP));
      this.turn += this.speed * dt;
    }
    if (this.state === "landing" && Math.abs(this.goal - this.turn) < 5e-4 && Math.abs(this.speed) < 0.01) this.show(this.next);
  }

  /** What is painted on a face. Around the ones that stop in front there is nothing, only their colour. */
  face(index: number): Face {
    if (index === 0) return this.shown;
    const under = this.shown.below?.paper ?? this.shown.paper;
    if (index < 0) return { digit: null, paper: under };
    if (this.state === "landing" && index >= this.goal - this.below) {
      if (index === this.goal) return this.next;
      return { digit: null, paper: index > this.goal ? this.next.paper : (this.next.below?.paper ?? this.next.paper) };
    }
    return { digit: this.state === "still" ? null : (index * 7 + 3) % 10, paper: this.shown.paper };
  }
}
