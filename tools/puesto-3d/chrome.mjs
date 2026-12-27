// Opens a page in a throwaway headless Chrome and drives it over the DevTools protocol.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Draws with the real graphics card: the software renderer is too slow for a 3D page. */
export const GPU = ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"];

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(what, get, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(150)) {
    const value = await Promise.resolve().then(get).catch(() => null);
    if (value) return value;
  }
  throw new Error(`Timed out waiting for ${what}`);
}

export async function withPage({ width, height, args = [], onEvent }, work) {
  const profile = mkdtempSync(join(tmpdir(), "puesto-"));
  const chrome = spawn("google-chrome-stable", ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, ...args, "about:blank"], { stdio: "ignore" });
  const closed = new Promise((r) => chrome.once("close", r));
  try {
    const port = await until("Chrome", () => readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
    const tab = await until("a tab", async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"));
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));

    let id = 0;
    const waiting = new Map();
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        waiting.set(++id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.method) return onEvent?.(m, send);
      const { resolve, reject } = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) reject(new Error(m.error.message));
      else resolve(m.result);
    };
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(result.description ?? exceptionDetails.text);
      return result.value;
    };

    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await work({ send, evaluate, until: (what, expression, ms) => until(what, () => evaluate(expression), ms) });
    ws.close();
  } finally {
    chrome.kill();
    await closed;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
