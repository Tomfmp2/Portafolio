/** What each vertex takes: where it is, what it is made of, where it faces and the light that was worked out for it. */
const STRIDE = 16;
/** Numbers kept for each vertex in the file, one after another for all of them. */
const TRACKS = 10;

export interface Model {
  vertices: ArrayBuffer;
  corners: Uint16Array<ArrayBuffer>;
  /** Corners of everything but the glass, that goes last. */
  solid: number;
  /** The ground around it, seen from above: how much sky gets to each point and how much light from its tail lamps. */
  ground: { width: number; height: number; pixels: Uint8Array<ArrayBuffer> };
}

/**
 * The Renault 4, made light for the page from the model of 3 million triangles (credits in lib/content.ts).
 * Each number is the difference with the one before, with its low and its high bytes apart: that way it takes
 * less than half when it is compressed.
 */
export async function loadRenault(url: string): Promise<Model> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`);
  const plain = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const [count, total, solid, , width, height] = new Uint32Array(plain, 0, 6);
  const bytes = new Uint8Array(plain, 24);
  let at = 0;
  const track = (length: number) => {
    const from = at;
    at += length * 2;
    return (i: number) => bytes[from + i] | (bytes[from + length + i] << 8);
  };
  const differences = (length: number, write: (i: number, value: number) => void) => {
    const read = track(length);
    let value = 0;
    for (let i = 0; i < length; i++) {
      const step = read(i);
      write(i, value += (step >>> 1) ^ -(step & 1));
    }
  };

  const vertices = new ArrayBuffer(count * STRIDE);
  const view = new DataView(vertices);
  for (let place = 0; place < TRACKS; place++) {
    differences(count, (i, value) => {
      const to = i * STRIDE;
      if (place < 3) view.setInt16(to + place * 2, value, true);
      else if (place < 5) view.setInt16(to + 8 + (place - 3) * 2, Math.round((value / 511) * 32767), true);
      else if (place === 5) {
        view.setUint8(to + 6, value & 15);
        view.setUint8(to + 7, value >> 4);
      } else view.setUint8(to + 12 + place - 6, value);
    });
  }

  const corners = new Uint16Array(total);
  const back = track(total);
  let fresh = 0;
  for (let i = 0; i < total; i++) {
    corners[i] = fresh - back(i);
    if (corners[i] === fresh) fresh++;
  }
  const pixels = new Uint8Array(width * height * 2);
  for (const channel of [0, 1]) differences(width * height, (i, value) => { pixels[i * 2 + channel] = value; });
  return { vertices, corners, solid, ground: { width, height, pixels } };
}

/** Tells the card how each vertex is laid out. */
export function layOut(gl: WebGL2RenderingContext) {
  const { SHORT, UNSIGNED_BYTE } = gl;
  const tracks = [[3, SHORT, false, 0], [2, UNSIGNED_BYTE, false, 6], [2, SHORT, true, 8], [4, UNSIGNED_BYTE, true, 12]] as const;
  tracks.forEach(([size, type, unit, offset], place) => {
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, size, type, unit, STRIDE, offset);
  });
}
