import { signedDistance } from "@/lib/distance-field";

/**
 * A theatre sign: takes a lettering, finds the middle of its strokes and screws
 * a bulb every few pixels along them. Only redraws while a bulb is changing.
 */

interface Bulb {
  x: number;
  y: number;
  /** Seconds the current reaches it after the switch. */
  delay: number;
  level: number;
  flare: number;
  dead: boolean;
}

export interface SignOptions {
  lines: string[];
  font: (px: number) => string;
  still: boolean;
}

const WAVE_SECONDS = 1.1;
/** The lettering is studied at a reduced size: enough to find the strokes. */
const STUDY_HEIGHT = 260;

function sprite(size: number, paint: (pen: CanvasRenderingContext2D, centre: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.ceil(size);
  const pen = canvas.getContext("2d");
  if (pen) paint(pen, size / 2);
  return canvas;
}

function radial(pen: CanvasRenderingContext2D, centre: number, radius: number, stops: [number, string][], shift = 0) {
  const fill = pen.createRadialGradient(centre - shift, centre - shift, 0, centre, centre, radius);
  stops.forEach(([at, colour]) => fill.addColorStop(at, colour));
  pen.fillStyle = fill;
  pen.beginPath();
  pen.arc(centre, centre, radius, 0, Math.PI * 2);
  pen.fill();
}

export class BulbSign {
  private pen: CanvasRenderingContext2D;
  private bulbs: Bulb[] = [];
  private board = document.createElement("canvas");
  private art: { off: HTMLCanvasElement; on: HTMLCanvasElement; glow: HTMLCanvasElement } | null = null;
  private radius = 5;
  private ratio = 1;
  private lit = false;
  private since = 0;
  private frame = 0;
  private last = 0;
  private visible = false;
  private flicker = 0;

  constructor(private canvas: HTMLCanvasElement, private options: SignOptions) {
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("Sin lienzo 2D");
    this.pen = pen;
  }

  layout(width: number, height: number, ratio: number) {
    if (!width || !height) return;
    this.ratio = ratio;
    this.canvas.width = this.board.width = Math.round(width * ratio);
    this.canvas.height = this.board.height = Math.round(height * ratio);
    const { lines, font } = this.options;
    const ruler = this.pen;
    ruler.font = font(100);
    const widest = Math.max(...lines.map((line) => ruler.measureText(line).width));
    const px = Math.min((width * 0.9 * 100) / widest, (height * 0.94) / (lines.length * 0.98 + 0.08));
    this.radius = Math.max(2.1, px * 0.0205);

    const write = (pen: CanvasRenderingContext2D, scale: number, draw: "fillText" | "strokeText") => {
      pen.font = font(px * scale);
      pen.textAlign = "center";
      pen.textBaseline = "alphabetic";
      lines.forEach((line, i) => pen[draw](line, (width / 2) * scale, (height / 2 + (i - (lines.length - 1) / 2) * px * 0.9 + px * 0.27) * scale));
    };

    this.paintBoard(write, px);
    const known = this.bulbs;
    this.bulbs = this.screwIn(write, width, height).map((spot, i) => ({
      ...spot,
      delay: (spot.x / width) * WAVE_SECONDS + ((i * 7919) % 13) * 0.012,
      level: this.lit ? 1 : 0,
      flare: 0,
      dead: known[i]?.dead ?? false,
    }));
    const { radius } = this;
    this.art = {
      off: sprite(radius * 2 * ratio, (pen, c) => {
        radial(pen, c, c, [[0, "#9a5a2c"], [0.55, "#5c2814"], [1, "#2a0b08"]], c * 0.25);
        pen.fillStyle = "rgba(255, 226, 190, 0.55)";
        pen.beginPath();
        pen.arc(c * 0.66, c * 0.6, c * 0.16, 0, Math.PI * 2);
        pen.fill();
      }),
      on: sprite(radius * 2 * ratio, (pen, c) => radial(pen, c, c, [[0, "#ffffff"], [0.42, "#fff3cf"], [0.8, "#ffcf73"], [1, "#f0983a"]])),
      glow: sprite(radius * 9 * ratio, (pen, c) => radial(pen, c, c, [[0, "rgba(255, 176, 74, 0.5)"], [0.25, "rgba(255, 132, 40, 0.2)"], [1, "rgba(255, 90, 20, 0)"]])),
    };
    this.wake();
  }

  /** The metal letters the bulbs are screwed to. */
  private paintBoard(write: (pen: CanvasRenderingContext2D, scale: number, draw: "fillText" | "strokeText") => void, px: number) {
    const pen = this.board.getContext("2d");
    if (!pen) return;
    pen.lineJoin = pen.lineCap = "round";
    const layer = (width: number, colour: string, shadow = 0, drop = 0) => {
      pen.shadowColor = shadow ? "rgba(20, 0, 4, 0.75)" : "transparent";
      pen.shadowBlur = shadow * this.ratio;
      pen.shadowOffsetY = drop * this.ratio;
      pen.lineWidth = width * this.ratio;
      pen.strokeStyle = pen.fillStyle = colour;
      write(pen, this.ratio, "strokeText");
      write(pen, this.ratio, "fillText");
    };
    layer(px * 0.118, "#2b0509", px * 0.14, px * 0.07);
    layer(px * 0.104, "#e2a94f");
    layer(px * 0.084, "#6d0d18");
    layer(px * 0.05, "#7f1220");
  }

  /** Walks along the middle of the strokes leaving a bulb at every step. */
  private screwIn(write: (pen: CanvasRenderingContext2D, scale: number, draw: "fillText" | "strokeText") => void, width: number, height: number) {
    const scale = Math.min(1, STUDY_HEIGHT / height);
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const study = document.createElement("canvas");
    study.width = w;
    study.height = h;
    const pen = study.getContext("2d", { willReadFrequently: true });
    if (!pen) return [];
    pen.lineWidth = 2.2;
    write(pen, scale, "fillText");
    write(pen, scale, "strokeText");
    const pixels = pen.getImageData(0, 0, w, h).data;
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3];
    const distance = signedDistance(alpha, w, h);

    const ridge: { x: number; y: number }[] = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (distance[i] < 0.7) continue;
      let higher = 0;
      for (const step of [1, -1, w, -w, w + 1, w - 1, 1 - w, -1 - w]) if (distance[i + step] > distance[i] + 0.12) higher++;
      if (higher <= 2) ridge.push({ x, y });
    }

    const gap = this.radius * 2.32 * scale;
    const spots: { x: number; y: number }[] = [];
    let left = ridge;
    let current = left.reduce((a, b) => (b.x < a.x ? b : a), left[0]);
    while (left.length && current) {
      const { x, y } = current;
      spots.push({ x: x / scale, y: y / scale });
      let nearest = Infinity;
      let next: typeof current | undefined;
      left = left.filter((p) => {
        const far = Math.hypot(p.x - x, p.y - y);
        if (far < gap) return false;
        if (far < nearest) { nearest = far; next = p; }
        return true;
      });
      if (!next) break;
      current = next;
    }
    return spots;
  }

  show(visible: boolean) {
    this.visible = visible;
    if (visible) this.wake();
  }

  power(lit: boolean) {
    if (lit === this.lit) return;
    this.lit = lit;
    this.since = performance.now();
    this.wake();
  }

  /** The bulbs near the pointer burn brighter. */
  warm(x: number, y: number) {
    if (!this.lit) return;
    const reach = this.radius * 9;
    for (const bulb of this.bulbs) {
      const far = Math.hypot(bulb.x - x, bulb.y - y);
      if (far < reach) bulb.flare = Math.max(bulb.flare, 1 - far / reach);
    }
    this.wake();
  }

  /** Unscrews (or screws back) the bulb under the pointer. */
  twist(x: number, y: number) {
    const bulb = this.bulbs.find((one) => Math.hypot(one.x - x, one.y - y) < this.radius * 1.9);
    if (bulb) bulb.dead = !bulb.dead;
    this.wake();
    return Boolean(bulb);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.flicker);
  }

  private wake() {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const elapsed = this.options.still ? Infinity : (now - this.since) / 1000;
    let busy = false;
    for (const bulb of this.bulbs) {
      const goal = bulb.dead ? 0 : elapsed > bulb.delay ? Number(this.lit) : Number(!this.lit);
      if (elapsed <= bulb.delay) busy = true;
      const change = goal - bulb.level;
      bulb.level = Math.abs(change) < 0.01 ? goal : bulb.level + change * (1 - Math.exp(-dt * (goal ? 26 : 9)));
      bulb.flare = bulb.flare < 0.01 ? 0 : bulb.flare * Math.exp(-dt * 3.2);
      if (bulb.level !== goal || bulb.flare) busy = true;
    }
    this.draw();
    this.frame = busy ? requestAnimationFrame(this.tick) : 0;
    if (!busy && this.lit && this.visible && !this.options.still) this.hiccup();
  };

  /** Every now and then the current dips in one bulb, as in any old sign. */
  private hiccup() {
    clearTimeout(this.flicker);
    this.flicker = window.setTimeout(() => {
      const bulb = this.bulbs[Math.floor(Math.random() * this.bulbs.length)];
      if (bulb && !bulb.dead) bulb.level = 0.15;
      if (this.visible) this.wake();
    }, 500 + Math.random() * 1600);
  }

  private draw() {
    const { pen, art, ratio, radius, bulbs } = this;
    if (!art) return;
    pen.clearRect(0, 0, this.canvas.width, this.canvas.height);
    pen.globalAlpha = 1;
    pen.drawImage(this.board, 0, 0);
    const stamp = (image: HTMLCanvasElement, bulb: Bulb, size: number) =>
      pen.drawImage(image, (bulb.x - size) * ratio, (bulb.y - size) * ratio, size * 2 * ratio, size * 2 * ratio);
    for (const bulb of bulbs) if (bulb.level < 1) stamp(art.off, bulb, radius);
    pen.globalCompositeOperation = "lighter";
    for (const bulb of bulbs) {
      if (!bulb.level) continue;
      pen.globalAlpha = bulb.level * 0.8;
      stamp(art.glow, bulb, radius * (4.2 + bulb.flare * 3.4));
    }
    pen.globalCompositeOperation = "source-over";
    for (const bulb of bulbs) {
      if (!bulb.level) continue;
      pen.globalAlpha = bulb.level;
      stamp(art.on, bulb, radius * (1 + bulb.flare * 0.5));
    }
  }
}
