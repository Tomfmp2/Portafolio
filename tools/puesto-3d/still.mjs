// Photographs the hero's desk on a transparent background: the image shown until the 3D is ready, or instead of it.
// node still.mjs <url of the running site> <output .png>
import { writeFileSync } from "node:fs";
import { GPU, wait, withPage } from "./chrome.mjs";

const [url, out] = process.argv.slice(2);
const SIZE = { width: 1220, height: 1000 };
const MARGIN = 100;
// Only the canvas, and the box that frames it at the size of the photograph.
const STYLE = `
  html, body, #inicio { background: none !important; }
  body *, body::before, body::after { visibility: hidden !important; }
  .hero-stage, .hero-stage * { visibility: visible !important; }
  .hero-art { position: fixed !important; inset: ${MARGIN}px auto auto ${MARGIN}px; width: ${SIZE.width}px !important; height: ${SIZE.height}px; }`;

await withPage({ width: SIZE.width + 2 * MARGIN, height: SIZE.height + 2 * MARGIN, args: GPU }, async ({ send, evaluate, until }) => {
  await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  await send("Page.navigate", { url });
  await until("the page", "document.readyState === 'complete' && !!document.querySelector('.hero-art')", 30000);
  await evaluate(`document.head.append(Object.assign(document.createElement("style"), { textContent: ${JSON.stringify(STYLE)} }))`);
  await until("the 3D", "!!document.querySelector('.hero-stage.is-live')", 30000);
  // The entrance and the terminal's first command.
  await wait(6000);
  const { data } = await send("Page.captureScreenshot", { format: "png", clip: { x: MARGIN, y: MARGIN, ...SIZE, scale: 1 } });
  writeFileSync(out, Buffer.from(data, "base64"));
});
