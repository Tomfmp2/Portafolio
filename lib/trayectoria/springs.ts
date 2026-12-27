import type { Posture } from "./view";

/** How the body rides: how fast it swings, per second, and how much of each swing dies away. */
const PITCH = { rate: 9.5, damping: 0.34 };
const ROLL = { rate: 7, damping: 0.5 };
const RIDE = { rate: 13, damping: 0.42 };
/** Speed that counts as going fast, in lengths of `near` per second, and how soon a change of speed is felt. */
const FAST = 9;
const FEEL = 9;
/** What the body gives, in radians and metres: when it speeds up or brakes, on a bend (these cars lean a lot) and on the bumps of the road. */
const GIVES = { pitch: 0.030, roll: 26, bump: 0.011 };
const MOST_ROLL = 0.10;
/** How far it wanders in its lane, and over how many metres. */
const WANDERS = { far: 0.09, every: 46 };
const TYRE = 0.2545;
/** Below this, nobody can see it move. */
const QUIET = 2e-4;

const clamp = (value: number, most: number) => Math.min(most, Math.max(-most, value));

class Spring {
  at = 0;
  private speed = 0;

  constructor(private readonly rate: number, private readonly damping: number) {}

  /** Swings for some seconds towards a place, and says whether it is still moving. */
  swing(to: number, seconds: number) {
    // Small steps: a long one would make it swing further each time.
    const steps = Math.max(1, Math.ceil(seconds * 120));
    for (let i = 0; i < steps; i++) {
      this.speed += ((to - this.at) * this.rate * this.rate - this.speed * 2 * this.damping * this.rate) * (seconds / steps);
      this.at += this.speed * (seconds / steps);
    }
    return Math.abs(this.speed) + Math.abs(to - this.at) > QUIET;
  }

  settle() {
    this.at = this.speed = 0;
  }
}

/** The body of the car over its wheels. */
export class Springs {
  /** From 0 to 1, how fast the car goes. */
  pace = 0;
  private readonly pitch = new Spring(PITCH.rate, PITCH.damping);
  private readonly roll = new Spring(ROLL.rate, ROLL.damping);
  private readonly up = new Spring(RIDE.rate, RIDE.damping);
  private drift = 0;
  private yaw = 0;
  private turned = 0;

  /** Rides for some seconds: `advanced` are the metres covered meanwhile, and `travelled`, all of them. Says whether anything has moved. */
  ride(seconds: number, { advanced, travelled, bend, near }: { advanced: number; travelled: number; bend: number; near: number }) {
    if (!seconds) return false;
    const wanted = clamp(advanced / near / seconds / FAST, 1);
    const change = (wanted - this.pace) * (1 - Math.exp(-FEEL * seconds));
    this.pace += change;
    const fast = Math.abs(this.pace);
    const pushed = clamp(change / seconds / FEEL, 1);
    const bumps = Math.sin(travelled * 1.9) * 0.5 + Math.sin(travelled * 4.3 + 1) * 0.3 + Math.sin(travelled * 0.71) * 0.5;
    this.drift = Math.sin((travelled / WANDERS.every) * Math.PI) * WANDERS.far;
    this.yaw = Math.cos((travelled / WANDERS.every) * Math.PI) * WANDERS.far * (Math.PI / WANDERS.every);
    this.turned = (travelled / TYRE) % (Math.PI * 2);
    return [
      this.pitch.swing(pushed * GIVES.pitch, seconds),
      this.roll.swing(clamp(bend * GIVES.roll * fast, MOST_ROLL), seconds),
      this.up.swing(bumps * GIVES.bump * fast, seconds),
      Math.abs(change) > QUIET,
    ].some(Boolean);
  }

  settle() {
    this.pace = 0;
    for (const spring of [this.pitch, this.roll, this.up]) spring.settle();
  }

  /** At the start of the trip the car has to be right where the plate of the last world was: `freed` goes from 0 to 1. */
  posture(freed: number): Posture {
    return { up: this.up.at * freed, pitch: this.pitch.at * freed, roll: this.roll.at * freed, drift: this.drift * freed, yaw: this.yaw * freed, turned: this.turned };
  }
}
