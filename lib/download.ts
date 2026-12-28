/** Milliseconds without receiving anything after which the first try is taken for stuck. Each one waits longer than the last. */
const SILENCE = 5000;
/** Times that a file is asked for before giving it up, and milliseconds between the first two. */
const TRIES = 5;
const PAUSE = 400;

/**
 * When a connection gets stuck, all that goes through it waits, sometimes for half a minute, and asking again
 * through the same one is no use. Browsers keep another one for what goes without credentials, so every other
 * try goes through it.
 */
async function receive(url: string, turn: number) {
  const control = new AbortController();
  let clock = 0;
  const listen = () => {
    clearTimeout(clock);
    clock = window.setTimeout(() => control.abort(), SILENCE * turn);
  };
  try {
    listen();
    const response = await fetch(url, { credentials: turn % 2 ? "same-origin" : "omit", priority: "low", signal: control.signal });
    if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`);
    const heard = new TransformStream<Uint8Array, Uint8Array>({
      transform(part, stream) {
        listen();
        stream.enqueue(part);
      },
    });
    return await new Response(response.body.pipeThrough(heard), { headers: response.headers }).blob();
  } finally {
    clearTimeout(clock);
  }
}

async function insist(url: string) {
  for (let turn = 1; ; turn++) {
    try {
      return await receive(url, turn);
    } catch (reason) {
      if (turn === TRIES) throw reason;
      await new Promise((resolve) => setTimeout(resolve, PAUSE * turn));
    }
  }
}

const asked = new Map<string, Promise<Blob>>();
/** They come one after the other: that way they hardly take anything from what somebody is waiting for on screen. */
let line: Promise<unknown> = Promise.resolve();

/** A file of the site. It is only downloaded once, however many times it is asked for. */
export function download(url: string) {
  const known = asked.get(url);
  if (known) return known;
  const file = line.then(() => insist(url));
  asked.set(url, file);
  line = file.catch(() => asked.delete(url));
  return file;
}

/** Asks for some files before anybody needs them, unless the visitor pays for each one or has asked for less. */
export function downloadAhead(urls: string[]) {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (!connection?.saveData) urls.forEach(download);
}
