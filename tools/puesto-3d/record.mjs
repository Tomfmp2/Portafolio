// Records a site while it scrolls, for the video inside the monitor.
// node record.mjs <url> <output folder> <seconds> <scroll px>   → frames/*.jpg + frames.txt (ffmpeg concat list)
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { GPU, wait, withPage } from "./chrome.mjs";

const [url, folder, seconds, distance] = process.argv.slice(2);
const out = resolve(folder);
mkdirSync(join(out, "frames"), { recursive: true });

const frames = [];
const onEvent = (m, send) => {
  if (m.method !== "Page.screencastFrame") return;
  frames.push({ at: m.params.metadata.timestamp, data: m.params.data });
  send("Page.screencastFrameAck", { sessionId: m.params.sessionId });
};

await withPage({ width: 1280, height: 800, args: [...GPU, "--hide-scrollbars"], onEvent }, async ({ send, evaluate }) => {
  await send("Page.navigate", { url });
  await wait(7000);
  // Floating contact buttons would sit still over the whole recording.
  await evaluate("document.querySelectorAll('a[href*=\"wa.me\"],a[href*=\"whatsapp\"]').forEach((a) => getComputedStyle(a).position === 'fixed' && (a.style.display = 'none'))");
  await send("Page.startScreencast", { format: "jpeg", quality: 90, everyNthFrame: 1 });
  await wait(1800);
  await evaluate(`new Promise((done) => {
    const t0 = performance.now();
    const ease = (t) => t * t * (3 - 2 * t);
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / ${Number(seconds) * 1000});
      scrollTo({ top: (0.35 * ease(p) + 0.65 * p) * ${Number(distance)}, behavior: "instant" });
      if (p < 1) requestAnimationFrame(tick);
      else done();
    };
    requestAnimationFrame(tick);
  })`);
  await wait(1200);
  await send("Page.stopScreencast");
  const list = ["ffconcat version 1.0"];
  frames.forEach((frame, i) => {
    const name = `frames/${String(i).padStart(4, "0")}.jpg`;
    writeFileSync(join(out, name), Buffer.from(frame.data, "base64"));
    list.push(`file ${name}`, `duration ${((frames[i + 1]?.at ?? frame.at + 1 / 30) - frame.at).toFixed(4)}`);
  });
  writeFileSync(join(out, "frames.txt"), list.join("\n"));
  const length = frames.at(-1).at - frames[0].at;
  console.log(`${frames.length} frames, ${length.toFixed(1)} s, ${(frames.length / length).toFixed(1)} fps`);
});
