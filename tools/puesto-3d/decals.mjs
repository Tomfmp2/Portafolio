// Renders each <section> of decals.html to a transparent PNG.
// node decals.mjs <folder with decals.html and fonts/> <output folder>
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { withPage } from "./chrome.mjs";

const [source, out] = process.argv.slice(2).map((p) => resolve(p));
const keyboard = readFileSync(new URL("../../lib/keyboard.json", import.meta.url), "utf8");

await withPage({ width: 2000, height: 2400, args: ["--allow-file-access-from-files"] }, async ({ send, evaluate, until }) => {
  await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  await send("Page.navigate", { url: `file://${source}/decals.html` });
  await until("decals.html", "typeof drawKeys === 'function' && document.readyState === 'complete'");
  await evaluate(`drawKeys(${keyboard})`);
  const sections = await evaluate("document.fonts.ready.then(() => [...document.querySelectorAll('section')].map((s) => { const { x, y, width, height } = s.getBoundingClientRect(); return { name: s.id, clip: { x, y, width, height, scale: 1 } }; }))");
  for (const { name, clip } of sections) {
    const { data } = await send("Page.captureScreenshot", { format: "png", clip });
    writeFileSync(join(out, `${name}.png`), Buffer.from(data, "base64"));
  }
  console.log(sections.map((s) => s.name).join(" "));
});
