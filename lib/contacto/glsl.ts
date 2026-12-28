import { CHANCE } from "@/lib/gl";

/**
 * The sand is a relief measured in pixels of the stage. What a finger does to it is kept as a
 * distance to the edge of the furrow: positive inside, negative outside. Joining two furrows is
 * keeping the greatest, and the wind that fills them in only has to take some away from all.
 */

const HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 u_size;
`;

const NOISE = `
uniform sampler2D u_chance;
float noise(vec2 p) {
  vec2 f = fract(p);
  return textureLod(u_chance, (floor(p) + f * f * (3.0 - 2.0 * f) + 0.5) / ${CHANCE}.0, 0.0).x;
}
`;

/** A stretch of furrow: a box around it, turned as it is. */
export const FINGER_BOX = `#version 300 es
uniform vec2 u_size;
/** Both ends. */
uniform vec4 u_path;
uniform vec2 u_finger;
out vec2 v_at;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vec2 along = u_path.zw - u_path.xy;
  float far = length(along), reach = u_finger.x + u_finger.y;
  along = far > 0.001 ? along / far : vec2(1.0, 0.0);
  vec2 at = (u_path.xy + u_path.zw) * 0.5 + along * corner.x * (far * 0.5 + reach) + vec2(-along.y, along.x) * corner.y * reach;
  v_at = at;
  gl_Position = vec4(at.x / u_size.x * 2.0 - 1.0, 1.0 - at.y / u_size.y * 2.0, 0.0, 1.0);
}`;

export const FINGER = `${HEAD}
uniform vec4 u_path;
/** Half the width of the furrow, and how far its edge has to be known. */
uniform vec2 u_finger;
in vec2 v_at;
out vec4 o_edge;
void main() {
  vec2 along = u_path.zw - u_path.xy, from = v_at - u_path.xy;
  float t = clamp(dot(from, along) / max(dot(along, along), 0.001), 0.0, 1.0);
  o_edge = vec4(u_finger.x - length(from - along * t));
}`;

export const WIND = `#version 300 es
precision highp float;
uniform float u_taken;
out vec4 o_edge;
void main() { o_edge = vec4(u_taken); }`;

/** From the furrows to the height of the sand. */
export const RELIEF = `${HEAD}
/** Pixels of the relief for each one of the stage. */
uniform float u_fine;
uniform sampler2D u_furrows;
uniform sampler2D u_word;
/** Place of the word: left, top, width and height; and pixels for each unit of its texture. */
uniform vec4 u_box;
uniform float u_unit;
/** How far the finger that writes it has come, and the gust that erases it. */
uniform vec2 u_fronts;
/** Where the letters of the page are: left, top, right and bottom. There the sand is calmer. */
uniform vec4 u_calm;
/** How large the dunes are seen: 1 from where the visitor writes, and less from above. */
uniform float u_near;
${NOISE}
out vec4 o_height;

/** Height of the sand near the edge of a furrow: it goes down to the bottom, and what came out of it stays on both sides. */
float furrow(float edge) {
  return (edge > 0.0 ? -10.5 * (1.0 - exp(-edge / 10.0)) : 0.0) + 3.6 * exp(-pow((edge + 5.0) / 4.4, 2.0)) + 1.1 * exp(-pow((edge + 13.0) / 7.0, 2.0));
}

float ripples(vec2 p) {
  vec2 bent = p + 34.0 * vec2(noise(p / 170.0), noise(p / 130.0 + 7.0));
  float crest = 0.5 + 0.5 * sin(bent.y * 0.235 + bent.x * 0.035 + 3.4 * noise(bent / vec2(150.0, 60.0) + 20.0));
  return pow(crest, 1.5) * (0.35 + 1.1 * noise(p / 240.0 + 3.0));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, u_size.y * u_fine - gl_FragCoord.y) / u_fine;
  vec2 furrows = texelFetch(u_furrows, ivec2(gl_FragCoord.xy), 0).rg;
  float edge = furrows.y;
  vec2 uv = (p - u_box.xy) / u_box.zw;
  if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
    float written = textureLod(u_word, uv, 0.0).r * u_unit;
    // The end of the furrow is round while the finger is still on its way.
    float slant = p.x + (p.y - u_box.y - u_box.w * 0.5) * 0.35;
    written -= max(0.0, slant - u_fronts.x) * 0.9 + 0.35 * max(0.0, u_fronts.y - p.x) * (0.7 + 0.6 * noise(p / 40.0));
    edge = max(edge, written);
  }
  // Crumbs that fall on both sides.
  float crumbs = (noise(p / 6.0) - 0.5) * 3.2 + (noise(p / 2.6 + 11.0) - 0.5) * 2.0;
  edge += crumbs;
  // The lines of the page are traced with something thinner than a finger.
  float height = furrow(edge) + 0.34 * furrow(furrows.x * 1.7 + crumbs * 0.5);
  vec2 out_ = max(u_calm.xy - p, p - u_calm.zw);
  float calm = smoothstep(-10.0, 110.0, max(out_.x, out_.y));
  float untouched = smoothstep(2.0, -16.0, max(edge, furrows.x));
  // Seen from the middle of the stage, and never from a negative place: the noise has no other side.
  vec2 q = (p - u_size * 0.5) / u_near + u_size * 4.0;
  float dunes = 26.0 * noise(q / 420.0) + 9.0 * noise(q / 150.0 + 5.0);
  o_height = vec4(height + (ripples(q) * 3.1 * untouched * mix(0.22, 1.0, calm) + dunes * mix(0.45, 1.0, calm)) * u_near);
}`;

export const SAND = `${HEAD}
uniform float u_ratio;
uniform sampler2D u_height;
/** Where the sun is: its direction over the ground and the tangent of its height. */
uniform vec3 u_sun;
${NOISE}
out vec4 o_colour;

const vec3 SHADE = vec3(0.235, 0.0150, 0.0040), BASE = vec3(1.0, 0.102, 0.0137), GLOW = vec3(1.0, 0.40, 0.155);

float height(vec2 p) { return textureLod(u_height, vec2(p.x, u_size.y - p.y) / u_size, 0.0).r; }

void main() {
  vec2 pixel = gl_FragCoord.xy;
  vec2 p = vec2(pixel.x, u_size.y * u_ratio - pixel.y) / u_ratio;
  float here = height(p);
  vec2 slope = vec2(height(p + vec2(1.0, 0.0)) - height(p - vec2(1.0, 0.0)), height(p + vec2(0.0, 1.0)) - height(p - vec2(0.0, 1.0))) * 0.5;

  // Grains, each one turned its own way.
  vec4 grain = texelFetch(u_chance, ivec2(pixel) & ${CHANCE - 1}, 0);
  vec4 coarse = texelFetch(u_chance, ivec2(pixel / (1.6 * u_ratio) + 91.0) & ${CHANCE - 1}, 0);
  slope += (grain.xy - 0.5) * 0.16 + (coarse.xy - 0.5) * 0.22;

  // Lit as much as it faces the sun, taking flat sand as one.
  vec3 normal = normalize(vec3(-slope, 1.0));
  vec3 sun = normalize(vec3(u_sun.xy, u_sun.z));
  float lit = max(dot(normal, sun), 0.0) / sun.z;
  float shadow = 0.0;
  for (int i = 1; i <= 9; i++) {
    float far = float(i) * 3.4 - 1.6;
    shadow = max(shadow, (height(p + u_sun.xy * far) - here - far * u_sun.z) / (1.0 + far * 0.10));
  }
  lit *= 1.0 - 0.86 * smoothstep(0.0, 1.5, shadow);
  lit *= 0.90 + 0.12 * grain.z + 0.10 * coarse.z;

  vec3 colour = mix(SHADE, BASE, smoothstep(0.0, 1.0, lit));
  colour = mix(colour, GLOW, 1.0 - exp(-max(lit - 1.0, 0.0) * 0.62));
  // A few of them are quartz, and some are dark.
  colour *= 1.0 - 0.45 * step(0.985, coarse.w);
  colour += vec3(1.0, 0.72, 0.45) * step(0.9955, grain.w) * min(lit, 1.6) * 0.55;
  o_colour = vec4(pow(colour, vec3(1.0 / 2.2)) + (grain.z - 0.5) / 200.0, 1.0);
}`;
