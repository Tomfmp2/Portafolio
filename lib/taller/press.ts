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

  /** What has to end up on the plate. */
  get marks() {
    return this.wanted.filter((mark) => mark !== null);
  }

  ask(plate: string, line: string) {
    this.wanted = Array.from({ length: PLACES }, (_, i): string | null => plate[i] ?? null).concat(line);
  }

  /** Everything in its place at once, for visitors who asked for less motion. */
  settle(ready: (mark: string) => boolean) {
    this.dies.forEach((die, i) => {
      const mark = this.wanted[i];
      die.set(mark && ready(mark) ? mark : null);
    });
    this.blows = [];
  }

  /** Stamps some places before the visitor gets to see the plate. Says whether there was anything to do. */
  print(from: number, ready: (mark: string) => boolean) {
    const missing = this.dies.map((die, place) => ({ die, place, mark: this.wanted[place] }))
      .filter(({ die, place, mark }) => place >= from && place < PLACES && die.mark !== mark && (!mark || ready(mark)));
    missing.forEach(({ die, mark }) => die.set(mark));
    return missing.length > 0;
  }

  /** `ready` says whether the die of a mark exists already. Until it does, that place and the next ones wait. */
  advance(seconds: number, ready: (mark: string) => boolean) {
    this.rest -= seconds;
    this.blows = this.blows.map(({ place, age }) => ({ place, age: age + seconds })).filter(({ age }) => age < RINGING);
    let waiting = false;
    this.dies.forEach((die, place) => {
      const mark = this.wanted[place];
      if (die.mark !== mark) {
        if (die.mark) die.flatten();
        else if (mark && !waiting) {
          waiting = this.rest > 0 || !ready(mark);
          if (!waiting) this.hit(die, mark, place);
        }
      }
      die.advance(seconds);
    });
  }

  private hit(die: Die, mark: string, place: number) {
    die.stamp(mark);
    this.rest = BEAT;
    this.blows = [{ place, age: 0 }, ...this.blows].slice(0, BLOWS);
  }
}
