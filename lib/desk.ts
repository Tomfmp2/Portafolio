import keyboard from "./keyboard.json";

/**
 * What the hero (DOM, GSAP, input) and its 3D desk (components/site/three/Desk.tsx) share: plain
 * numbers that timelines tween and the render loop reads, so nothing re-renders React per frame.
 */
export interface DeskRig {
  /** 0: the desk framed in the page. 1: the camera is inside the monitor. */
  zoom: number;
  /** 0: the camera still off to one side. 1: arrived. */
  arrival: number;
  /** 0: day. 1: the lights are off and the lamp is on. */
  night: number;
  /** Asks the 3D for a new frame; a no-op until it has loaded. */
  invalidate: () => void;
  /** The same, after the picture on the monitor has changed. */
  repaint: () => void;
  /** Pushes a keycap down and lets it go. */
  press: (key: number) => void;
}

export const createRig = (): DeskRig => ({ zoom: 0, arrival: 1, night: 0, invalidate: () => {}, repaint: () => {}, press: () => {} });

/* ---------- Keyboard ---------- */

/** Every legend in the order the model numbers its keys (keyboard.json also builds the model). */
const LEGENDS = keyboard.flat().map(([legend]) => String(legend));
const BACKSPACE = LEGENDS.indexOf("Borrar");
const ENTER = LEGENDS.indexOf("Enter");

/** The keycap for a `KeyboardEvent.key`, or -1 if the model doesn't have it. */
export function keyIndex(key: string) {
  if (key === "Backspace") return BACKSPACE;
  if (key === "Enter") return ENTER;
  return key.length === 1 ? LEGENDS.indexOf(key.toUpperCase()) : -1;
}

/** What a keycap types, as a `KeyboardEvent.key`; null for keys that only move (Tab, Ctrl…). */
export function keyFor(index: number) {
  if (index === BACKSPACE) return "Backspace";
  if (index === ENTER) return "Enter";
  const legend = LEGENDS[index];
  return legend?.length === 1 ? legend.toLowerCase() : null;
}

/* ---------- Terminal ---------- */

export type Action = "feria" | "ocap" | "light" | "contact";
export interface TerminalCopy {
  /** The command that lists the projects, and what it prints. */
  list: string;
  projects: string[];
  help: string[];
  unknown: string;
  commands: Record<Action, string>;
}
export interface TerminalLine {
  text: string;
  command?: boolean;
}

/** Both work in either language. */
const HELP = ["ayuda", "help"];
/** Longest command that still fits on the screen's line. */
const MAX_INPUT = 18;

/** The monitor's shell. It holds text only; DeskScreen draws it and Hero carries out the actions. */
export class Terminal {
  lines: TerminalLine[] = [];
  input = "";

  constructor(private copy: TerminalCopy) {}

  /** What Enter would run: the typed text completed to the first command that starts with it. */
  get suggestion() {
    const all = [...Object.values(this.copy.commands), this.copy.list, ...HELP];
    return all.find((command) => command.startsWith(this.input)) ?? this.input;
  }

  /** Feeds one key. Returns the action to carry out when a command asks for one. */
  type(key: string): Action | null {
    if (key === "Backspace") this.input = this.input.slice(0, -1);
    else if (key === "Enter") return this.run(this.suggestion);
    else if (key.length === 1 && this.input.length < MAX_INPUT) this.input += key.toLowerCase();
    return null;
  }

  private run(command: string): Action | null {
    this.input = "";
    this.lines.push({ text: command, command: true });
    const action = (Object.keys(this.copy.commands) as Action[]).find((a) => this.copy.commands[a] === command);
    if (action) return action;
    const output = command === this.copy.list ? this.copy.projects : HELP.includes(command) ? this.copy.help : [this.copy.unknown];
    this.lines.push(...output.map((text) => ({ text })));
    return null;
  }

  reset() {
    this.lines = [];
    this.input = "";
  }
}
