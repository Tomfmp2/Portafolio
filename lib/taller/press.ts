import { Die } from "./die";

/** Letters of a plate. The line of text under them is the place that follows. */
export const PLACES = 6;
/** Blows that can be ringing in the metal at the same time. */
export const BLOWS = 4;
/** Seconds between two blows, and until one of them has died out. */
const BEAT = 0.085;
const RINGING = 0.7;

export interface Blow {
  /** Place that was hit. */
  place: number;
  /** Seconds since then. */
  age: number;
}

/** Stamps what it is asked for on the plate, one blow after another. What changes is hammered flat first. */
export class Press {
  readonly dies = Array.from({ length: PLACES + 1 }, () => new Die());
  blows: Blow[] = [];
  private wanted: (string | null)[] = this.dies.map(() => null);
  private rest = 0;

  get still() {
    return !this.blows.length && this.dies.every((die, i) => die.still && die.mark === this.wanted[i]);
  }

  ask(plate: string, line: string) {
    this.wanted = Array.from({ length: PLACES }, (_, i): string | null => plate[i] ?? null).concat(line);
  }

  /** Everything in its place at once, for visitors who asked for less motion. */
  settle() {
    this.dies.forEach((die, i) => die.set(this.wanted[i]));
    this.blows = [];
  }

  advance(seconds: number) {
    this.rest -= seconds;
    this.blows = this.blows.map(({ place, age }) => ({ place, age: age + seconds })).filter(({ age }) => age < RINGING);
    this.dies.forEach((die, place) => {
      const mark = this.wanted[place];
      if (die.mark !== mark) {
        if (die.mark) die.flatten();
        else if (mark && this.rest <= 0) {
          die.stamp(mark);
          this.rest = BEAT;
          this.blows = [{ place, age: 0 }, ...this.blows].slice(0, BLOWS);
        }
      }
      die.advance(seconds);
    });
  }
}
