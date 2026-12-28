/** One triangle that covers the whole canvas. */
export const WHOLE_CANVAS = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID % 2, gl_VertexID / 2) * 4.0 - 1.0, 0.0, 1.0);
}`;

interface ParallelCompile { COMPLETION_STATUS_KHR: number }

/**
 * A program that compiles away from the page. Until it is `ready`, anything asked
 * of it would make the page wait, and a frame would be lost.
 */
export class Shader {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly places = new Map<string, WebGLUniformLocation | null>();
  private finished = false;

  constructor(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
    this.gl = gl;
    this.program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
    }
    gl.linkProgram(this.program);
  }

  get ready() {
    const { gl, program } = this;
    if (this.finished) return true;
    if (gl.isContextLost()) return false;
    const parallel = gl.getExtension("KHR_parallel_shader_compile") as ParallelCompile | null;
    if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const logs = (gl.getAttachedShaders(program) ?? []).map((shader) => gl.getShaderInfoLog(shader));
      throw new Error(`shader: ${logs.join(" ") || gl.getProgramInfoLog(program)}`);
    }
    return (this.finished = true);
  }

  use() {
    this.gl.useProgram(this.program);
  }

  /** Place of a uniform. Asking for it every frame is slow, so it is remembered. */
  at(name: string) {
    if (!this.places.has(name)) this.places.set(name, this.gl.getUniformLocation(this.program, name));
    return this.places.get(name)!;
  }
}

export interface Size {
  width: number;
  height: number;
}

/** A texture that ends at its edges and, with a size, has room to draw on it. */
export function plate(gl: WebGL2RenderingContext, filter: number, size?: Size, format: number = gl.RGBA16F) {
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
  if (size) gl.texStorage2D(gl.TEXTURE_2D, 1, format, size.width, size.height);
  return texture;
}

export function attach(gl: WebGL2RenderingContext, target: WebGLFramebuffer, textures: WebGLTexture[]) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  textures.forEach((texture, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0));
  gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
}

export function bind(gl: WebGL2RenderingContext, shader: Shader, name: string, texture: WebGLTexture | null, unit: number) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(shader.at(name), unit);
}

/** Side of the square of random numbers. A power of two. */
export const CHANCE = 256;

/** A square of random numbers, the same for everyone: what was checked is what is seen. */
export function chanceTexture(gl: WebGL2RenderingContext) {
  let seed = 20260727;
  const numbers = new Uint8Array(CHANCE * CHANCE * 4);
  for (let i = 0; i < numbers.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    numbers[i] = seed >>> 24;
  }
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, CHANCE, CHANCE, 0, gl.RGBA, gl.UNSIGNED_BYTE, numbers);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return texture;
}

/** An image decoded away from the page, ready to become a texture. */
export async function loadBitmap(src: string, options?: ImageBitmapOptions) {
  const response = await fetch(src);
  if (!response.ok) throw new Error(`${src}: ${response.status}`);
  return createImageBitmap(await response.blob(), options);
}
