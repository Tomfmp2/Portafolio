import type { Terminal } from "@/lib/desk";
import { MARKER, NIGHT } from "@/lib/palette";

/** The CRT glass in the model's units. The canvas below keeps its proportion. */
export const GLASS = { width: 2.3, height: 1.76 };
const WIDTH = 1280;
const HEIGHT = Math.round((WIDTH * GLASS.height) / GLASS.width);

/** The picture is the page's own night, so the dive ends on the same colour it lands on. */
const SCREEN = NIGHT;
const TEXT = "#ececec";
const SOFT = "#a3a3a3";
const FONT = 70;
const LINE = 104;
const PAD = { x: 116, y: 176 };
const ROWS = 7;

/** A box in canvas fractions (0–1). */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The picture on the monitor, drawn on a 2D canvas that the 3D glass uses as its texture: the
 * terminal, or a project's still placed exactly where the page will show its video.
 */
export default class DeskScreen {
  readonly canvas = document.createElement("canvas");
  cursor = true;
  /** 0: the tube is off. 1: full picture. */
  power = 1;
  /** The still that covers the terminal while the camera goes in, and how far it has opened. */
  still: { image: HTMLImageElement; box: Box; open: number } | null = null;

  private ctx = this.canvas.getContext("2d");
  private family: string;

  constructor(private terminal: Terminal) {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.family = getComputedStyle(document.documentElement).getPropertyValue("--font-mono-code").trim() || "monospace";
  }

  /**
   * The terminal's font is only fetched when something asks for it. Just the first family: next/font
   * lists a metric fallback built on a local Arial, and the whole load fails where there isn't one.
   */
  async loadFont() {
    await document.fonts.load(`500 ${FONT}px ${this.family.split(",")[0]}`).catch(() => {});
  }

  draw() {
    const { ctx } = this;
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.power < 1 ? "#050505" : SCREEN;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    if (this.power <= 0) return;
    if (this.power < 1) this.warmUp(ctx);
    this.drawTerminal(ctx);
    if (this.still) this.drawStill(ctx, this.still);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawTube(ctx);
  }

  /** The picture opens from a bright line, as an old tube does. */
  private warmUp(ctx: CanvasRenderingContext2D) {
    const height = Math.max(0.006, (this.power - 0.35) / 0.65);
    const width = Math.min(1, this.power / 0.35);
    ctx.translate((WIDTH * (1 - width)) / 2, (HEIGHT * (1 - height)) / 2);
    ctx.scale(width, height);
    ctx.fillStyle = height < 0.05 ? TEXT : SCREEN;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  private drawTerminal(ctx: CanvasRenderingContext2D) {
    const { terminal } = this;
    ctx.font = `500 ${FONT}px ${this.family}`;
    ctx.textBaseline = "alphabetic";
    const rows = terminal.lines.slice(-(ROWS - 1));
    const advance = ctx.measureText("0").width;
    const prompt = (y: number) => {
      ctx.fillStyle = MARKER;
      ctx.fillText("$", PAD.x, y);
      return PAD.x + advance * 2;
    };
    rows.forEach((row, i) => {
      const y = PAD.y + i * LINE;
      const x = row.command ? prompt(y) : PAD.x;
      ctx.fillStyle = row.command ? TEXT : SOFT;
      ctx.fillText(row.text, x, y);
    });
    const y = PAD.y + rows.length * LINE;
    const x = prompt(y);
    // The rest of the suggested command, dimmed: Enter accepts it.
    ctx.fillStyle = "#6f6f6f";
    ctx.fillText(terminal.suggestion, x, y);
    ctx.fillStyle = SCREEN;
    ctx.fillRect(x, y - FONT, advance * terminal.input.length, FONT * 1.3);
    ctx.fillStyle = TEXT;
    ctx.fillText(terminal.input, x, y);
    if (this.cursor) {
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = MARKER;
      ctx.fillRect(x + advance * terminal.input.length, y - FONT * 0.8, advance * 0.92, FONT);
      ctx.globalAlpha = 1;
    }
  }

  private drawStill(ctx: CanvasRenderingContext2D, { image, box, open }: NonNullable<DeskScreen["still"]>) {
    ctx.fillStyle = SCREEN;
    ctx.globalAlpha = Math.min(1, open * 3);
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const w = box.width * WIDTH;
    const h = box.height * HEIGHT;
    ctx.beginPath();
    ctx.save();
    // Opens from its middle line, like the tube.
    ctx.rect(box.x * WIDTH, (box.y + (box.height * (1 - open)) / 2) * HEIGHT, w, h * open);
    ctx.clip();
    ctx.drawImage(image, box.x * WIDTH, box.y * HEIGHT, w, h);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /** Faint scanlines and the darker rim of the glass. */
  private drawTube(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = "rgb(0 0 0 / 0.16)";
    for (let y = 0; y < HEIGHT; y += 8) ctx.fillRect(0, y, WIDTH, 3);
    const rim = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.5, WIDTH / 2, HEIGHT / 2, WIDTH * 0.66);
    rim.addColorStop(0, "rgb(0 0 0 / 0)");
    rim.addColorStop(1, "rgb(0 0 0 / 0.5)");
    ctx.fillStyle = rim;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }
}
