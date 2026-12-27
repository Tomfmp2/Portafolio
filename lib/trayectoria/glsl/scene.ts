import { CHANCE } from "@/lib/gl";
import { FALLS, SPRINGS } from "../view";

/** Numbers that every program of the scene reads, in the order in which they are written. */
export const SCENE_FLOATS = 32;

/** What every program of the scene knows. Lengths are metres: x grows to the right, y upwards and z ahead. */
export const SCENE = `#version 300 es
precision highp float;
precision highp int;
layout(std140) uniform Scene {
  /** Width and height of the stage, and the band of it that is being drawn: where it starts and how tall it is. */
  vec4 stage;
  /** Focal length, horizon, height of the eyes, and canvas pixels for each one of the stage. */
  vec4 lens;
  /** Metres driven, metres aside, metres driven in this frame, and bend of the road. */
  vec4 drive;
  /** High beams, dawn, brakes and reversing lamps. */
  vec4 light;
  /** The vehicle ahead: metres to it, half the distance between its lamps and their height; and 1 if the world is being seen in the water. */
  vec4 ahead;
  /** Pixels that the mountains take for each unit of tangent, how much the car has turned, where the sun is over the horizon and half its width. */
  vec4 far;
  /** On the way to the sun: how used the eyes are to its light. Metres ahead at which the road starts to fall to the valley. How much the vehicle ahead is turned. */
  vec4 closer;
  /** Its body over the springs: how high it is, how much it lifts its nose and how much it leans to the left. And metres that it has drifted aside. */
  vec4 body;
};
#define FOCAL lens.x
#define HORIZON lens.y
#define EYES lens.z
#define HIGH light.x
#define DAWN light.y
#define USED closer.x
#define CREST closer.y
#define IN_WATER (ahead.w > 0.5)
/** The road comes down from the airport, and levels out in the valley: what is far away is seen higher than where the road leads. */
#define SLOPE mix(0.075, 0.026, DAWN)
/** Past the crest, metres that the road falls for each one ahead, squared. */
const float FALLS = ${FALLS};
float drop(float z) { float past = max(z - CREST, 0.0); return past * past * FALLS; }
/** The last of the road that is seen: how many metres away it is, and how far under the horizon, as a tangent. */
float brow() { return sqrt(EYES / FALLS + CREST * CREST); }
float browLine() { return 2.0 * FALLS * (brow() - CREST); }
/** Metres to the point of the road that is seen so far under the horizon. */
float reach(float down) {
  if (EYES <= down * CREST) return EYES / down;
  float b = 2.0 * FALLS * CREST + down;
  return (b - sqrt(max(b * b - 4.0 * FALLS * (EYES + FALLS * CREST * CREST), 0.0))) / (2.0 * FALLS);
}
/** How much is seen, over the crest, of something that stands on the road. */
float over(float height, float z) {
  if (IN_WATER || z < brow()) return 1.0;
  return clamp((height - drop(z) - EYES + browLine() * z) * FOCAL * lens.w / z + 0.5, 0.0, 1.0);
}
const vec3 HEADLIGHT = vec3(1.0, 0.83, 0.60), TAIL = vec3(1.0, 0.022, 0.012), SUNLIGHT = vec3(1.0, 0.40, 0.10);
`;

/** A band of the stage, from side to side; `v_at` are its pixels, from the top left corner. */
export const BAND = `${SCENE}
uniform vec2 u_band;
out vec2 v_at;
void main() {
  vec2 corner = vec2(gl_VertexID % 2, gl_VertexID / 2);
  v_at = vec2(corner.x * stage.x, mix(u_band.x, u_band.y, corner.y));
  gl_Position = vec4(corner.x * 2.0 - 1.0, 1.0 - (v_at.y - stage.z) / stage.w * 2.0, 0.0, 1.0);
}`;

/** From a point of the road to the screen. */
export const PLACE = `
vec4 place(vec3 at) {
  float across = at.x - drive.y + drive.w * at.z * at.z;
  float height = (at.y - drop(at.z)) * (IN_WATER ? -1.0 : 1.0);
  vec2 pixel = vec2(stage.x * 0.5 + across / at.z * FOCAL, HORIZON + (EYES - height) / at.z * FOCAL);
  // The distance goes in w, so that what is painted on a surface follows its perspective.
  return vec4(pixel.x / stage.x * 2.0 - 1.0, 1.0 - (pixel.y - stage.z) / stage.w * 2.0, 0.0, 1.0) * at.z;
}
`;

/** The vehicle ahead: metres to the right of its middle, up from the road and forward from its plate. */
export const DRIVEN = `
const vec3 SPRINGS = vec3(0.0, ${SPRINGS.y}, ${SPRINGS.z});
/** What hangs from the springs moves with the body. */
vec3 carried(vec3 at) {
  vec3 from = at - SPRINGS;
  return at + vec3(-body.z * from.y, body.x + body.z * from.x + body.y * from.z, -body.y * from.y);
}
vec3 driven(vec3 at) { return vec3(at.x + body.w + closer.z * at.z, at.y, ahead.x + at.z); }
/** Its depth, only to know which of its parts hides the others. */
float depth(float z) {
  float first = max(ahead.x - 0.4, 0.03), last = ahead.x + 4.4;
  return (z * (last + first) - 2.0 * last * first) / (last - first);
}
`;

/** Light, air and film. */
export const LIGHT = `
uniform sampler2D u_chance;

/** The curve goes in the place that is asked for, so the graphics card does the rest with a single read. */
vec4 noises(vec2 p) {
  vec2 f = fract(p);
  return textureLod(u_chance, (floor(p) + f * f * (3.0 - 2.0 * f) + 0.5) / ${CHANCE}.0, 0.0);
}
float noise(vec2 p) { return noises(p).x; }

float stroke(float d, float wide) { return exp(-d * d / (wide * wide)); }

/** Two headlamps on something that stands on the road. The low beams stop at their own height, but on our side they climb 15 degrees. */
float beam(vec3 at, float raised) {
  vec2 way = vec2(at.x, at.y - 0.65) / at.z;
  float cut = way.y - max(way.x - 0.02, 0.0) * 0.27;
  float low = mix(0.06 * exp(-max(cut, 0.0) * 2.0), 1.0, smoothstep(0.075, -0.03, cut)) * (exp(-pow(abs(way.x - 0.05) / 0.50, 2.4)) + 0.34 * exp(-way.x * way.x / 1.3)) / (1.0 + at.z * at.z / 150.0);
  float high = exp(-dot(way * vec2(1.0, 1.3), way * vec2(1.0, 1.3)) / 0.30) / (1.0 + at.z * at.z / 900.0);
  return low + raised * high * 1.5;
}

/** The light of our lamps, and the one that the vehicle ahead leaves past it. */
float lamps(vec3 at) {
  float past = at.z - ahead.x - 3.0;
  float theirs = past > 0.0 ? beam(vec3(at.xy, past + 0.6), 0.0) * smoothstep(0.0, 2.5, past) * 0.75 : 0.0;
  return beam(vec3(at.x - drive.y, at.yz), HIGH) + theirs * (1.0 - DAWN);
}

/** The colour of the air just over the horizon, to a side of the sun; far things fade into it. */
vec3 haze(float across) {
  vec3 night = vec3(0.0170, 0.0230, 0.0430) + vec3(0.0420, 0.0240, 0.0120) * exp(-(across + 0.2) * (across + 0.2) * 1.8);
  float gold = smoothstep(0.25, 1.0, DAWN);
  return mix(night, vec3(0.056, 0.063, 0.102), smoothstep(0.0, 0.45, DAWN)) + (vec3(0.014, 0.011, 0.008) + vec3(0.62, 0.235, 0.085) * exp(-across * across * 1.5)) * gold * gold;
}

/** The film: ACES, as fitted by Stephen Hill. What is too bright loses its colour, as it does in a camera. */
vec3 film(vec3 c) {
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  c = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c;
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}

/** Something on the canvas that hides \`cover\` of what was there. In the water, light stays as it is: the road will need it whole. */
vec4 seen(vec3 colour, float cover) {
  if (IN_WATER) return vec4(min(colour, 60.0) * cover, cover);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  return vec4((film(colour) + grain / 150.0) * cover, cover);
}

/** Light that is added to what was there. */
vec4 shining(vec3 colour) { return vec4(IN_WATER ? min(colour, 60.0) : film(colour), 0.0); }
`;
