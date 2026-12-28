import { LANE } from "../route";
import { BAND, LIGHT, PLACE, SCENE } from "./scene";

export { BAND };

/** Words that can be in sight at the same time. */
export const IN_SIGHT = 4;
/** A word in the texture: they are all as wide as the lane. */
export const WORD = { width: 768, height: 160, capital: 128, margin: 14, smooth: 1 };
/** Side of the piece of asphalt that is repeated, in pixels and in metres. */
export const TILE = { pixels: 512, metres: 3 };

/**
 * Across the road, in metres from the middle of our lane. To the left, where the asphalt ends,
 * the guard rail, and the edge where the ground falls to the valley; to the right, the concrete
 * ditch, and the foot of the bank cut into the mountain.
 */
export const ROAD = { side: LANE / 2 + 0.22, left: -6.3, rail: -6.95, edge: -8.4, ditch: 2.55, bank: 3.3, end: 110 };

/** The trail of the sun on the wet road: from one of its readings to the next, how many times what a grain spreads, and at least how much of the picture. */
const GLARE = { step: 2.2, least: 0.075 };

const LAYOUT = `
const float LANE = ${LANE.toFixed(2)}, SIDE = ${ROAD.side.toFixed(2)}, LEFT = ${ROAD.left.toFixed(2)};
const float DITCH = ${ROAD.ditch.toFixed(2)}, BANK = ${ROAD.bank.toFixed(2)}, EDGE = ${ROAD.edge.toFixed(2)};
`;

/** What the light of the sky leaves on something that faces up. */
export const SKYLIGHT = `
vec3 skylight() {
  return mix(vec3(0.0090, 0.0125, 0.0235), vec3(0.105, 0.105, 0.150), smoothstep(0.0, 0.6, DAWN)) + vec3(0.30, 0.125, 0.055) * smoothstep(0.35, 1.0, DAWN);
}
/** Earth and grass; \`tone\` is how light the texture is there and \`green\`, how much grass there is. */
vec3 soil(float tone, float green) {
  return mix(vec3(0.150, 0.098, 0.058), vec3(0.098, 0.094, 0.040), green) * (0.25 + tone * 1.7);
}
`;

/** What each of our two lamps leaves on the road itself: the closer to them, the more they look down on it. */
export const BEAMS = `
vec2 beams(float x, float z) {
  if (z <= 0.6) return vec2(0.0);
  float reach = smoothstep(0.6, 4.2, z) * exp(-pow(z / 15.0, 1.5)) * 1.25 + HIGH * smoothstep(3.0, 14.0, z) * exp(-pow(z / 58.0, 1.4)) * 0.95;
  vec2 way = (vec2(x) + vec2(0.62, -0.62) - drive.y) / (z + 1.6);
  vec2 lobes = exp(-pow(abs(way - vec2(-0.02, 0.05)) / mix(0.40, 0.30, HIGH), vec2(2.2)));
  return reach * lobes * 0.62;
}
`;

/** Turns the photographs of the ground into what the road needs: slope of each grain, lightness and height. */
export const LAYING = `#version 300 es
precision highp float;
uniform sampler2D u_photo;
uniform int u_sheet;
out vec4 o_tile;
float photo(ivec2 at, int sheet) { return texelFetch(u_photo, ivec2(at.x & ${TILE.pixels - 1}, at.y & ${TILE.pixels - 1}) + ivec2(sheet * ${TILE.pixels}, 0), 0).r; }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  float height = photo(at, 1);
  vec2 slope = vec2(photo(at - ivec2(1, 0), 1) - photo(at + ivec2(1, 0), 1), photo(at - ivec2(0, 1), 1) - photo(at + ivec2(0, 1), 1));
  o_tile = u_sheet == 0 ? vec4(slope * 0.5 + 0.5, photo(at, 0), height) : vec4(photo(at, 2));
}`;

/** The road, after the rain: under the horizon and up to the edge where the ground falls. */
export const GROUND = `${SCENE}
/** Where each word starts and how long it is, its row in the texture, and how worn it is; below zero, it is only sketched. */
uniform vec4 u_mark[${IN_SIGHT}];
uniform float u_rows;
uniform sampler2D u_words, u_tile, u_verge, u_water, u_footprint;
in vec2 v_at;
out vec4 o_colour;
${LIGHT}${LAYOUT}${SKYLIGHT}${BEAMS}
/** Metres between the reflective studs. */
const float STUDS = 7.5;
/** What the disc of the sun has over the sky around it, for each unit of green, and how much green that sky has. Our tail lamps, pure red, never get there. */
const vec3 DISC = vec3(1.89, 1.0, 0.24);
const float GLOW = 0.80;

/** How much of a stretch of road, of a given length, has paint of a line that comes and goes. */
float line(float x, float centre, float width, float pixel) {
  return clamp((width * 0.5 - abs(x - centre)) / pixel + 0.5, 0.0, 1.0) * min(1.0, width / pixel);
}

/** How much paint a word leaves in a point, in x, and how much chalk, in y. Wear goes from 0 to 1; below zero, the word is only sketched. */
vec2 word(vec2 at, float row, float wear, vec2 step_, float z) {
  #define FIELD(uv) (textureLod(u_words, vec2((uv).x, (row + 1.0 - clamp((uv).y, 0.005, 0.995)) / u_rows), 0.0).r * ${WORD.height}.0)
  float d = FIELD(at);
  float pixel = max(0.02, abs(FIELD(at + vec2(step_.x, 0.0)) - d) + abs(FIELD(at + vec2(0.0, step_.y)) - d)) * 0.75;
  if (wear >= 0.0) return vec2(smoothstep(-pixel, pixel, d), 0.0);
  float edge = max(3.0 * min(1.0, 4.0 / z), 1.0) * pixel;
  return vec2(0.0, 1.0 - smoothstep(edge * 0.5, edge, abs(d)));
}

/** What the vehicle ahead lights in front of it. */
float beyond(float x, float past) {
  if (past < 0.0) return 0.0;
  vec2 lobes = exp(-pow(abs((vec2(x) + vec2(0.55, -0.55)) / (past + 1.4)) / 0.36, vec2(2.2)));
  return smoothstep(0.0, 4.0, past) * exp(-pow(past / 17.0, 1.4)) * (lobes.x + lobes.y);
}

/**
 * What gets to a point of the road from each of our lamps: the light goes under the bumper of the vehicle
 * ahead, where only its tyres stop it, but not through its body.
 */
vec2 let_by(float x, float z) {
  float back = ahead.x - 0.12, past = z - back;
  if (past <= 0.0) return vec2(1.0);
  vec2 from = drive.y + vec2(-0.62, 0.62);
  float middle = body.w, t = back / z, soft = 0.012 + 0.05 * past / back;
  vec2 across = mix(from, vec2(x), t) - middle;
  float height = 0.66 * (1.0 - t);
  vec2 blocked = smoothstep(0.29 - soft, 0.29 + soft, height) * smoothstep(0.78 + soft, 0.78 - soft, abs(across));
  t = min((ahead.x + 0.46) / z, 1.0);
  across = abs(mix(from, vec2(x), t) - middle - closer.z * 0.5);
  blocked = max(blocked, smoothstep(0.075 + soft, 0.075 - soft, abs(across - 0.611)) * smoothstep(0.0, 0.10, z - ahead.x - 0.42) * smoothstep(0.52, 0.46, 0.66 * (1.0 - t)));
  return 1.0 - blocked;
}

/** How much of the sun the vehicle hides from a point of the road: the shadow is softer the further it falls. */
float hidden(float x, float before) {
  float soft = 0.05 + max(before, 0.0) * 0.075;
  return smoothstep(0.74 + soft, 0.74 - soft, abs(x)) * smoothstep(-3.8, -3.4, before) * smoothstep(8.6, 5.0, before);
}

void main() {
  vec2 ray = vec2(v_at.x - stage.x * 0.5, v_at.y - HORIZON) / FOCAL;
  float down = max(ray.y, browLine() + 0.0001);
  float z = reach(down);
  float x = ray.x * z + drive.y - drive.w * z * z;
  float along = z + drive.x;
  // What a pixel covers on the road: near the crest, many metres ahead.
  float wide = z / (FOCAL * lens.w), deep = min(wide / max(down - 2.0 * FALLS * max(z - CREST, 0.0), 0.0001), 4.0) + drive.z;
  float ragged = (noise(vec2(along * 1.3, 3.5)) - 0.5) * 0.9 + (noise(vec2(along * 5.1, 8.5)) - 0.5) * 0.4;
  float cover = smoothstep(-wide, wide, x + ragged - EDGE) * clamp((ray.y - browLine()) * FOCAL * lens.w + 0.5, 0.0, 1.0);
  o_colour = vec4(0.0);
  if (cover <= 0.0) return;

  vec2 here = vec2(x, along), over = vec2(wide, 0.0), forth = vec2(ray.x * deep, deep);
  vec4 tile = textureGrad(u_tile, here / ${TILE.metres.toFixed(1)}, over / ${TILE.metres.toFixed(1)}, forth / ${TILE.metres.toFixed(1)});
  vec4 fine = textureGrad(u_tile, mat2(0.98, 0.17, -0.17, 0.98) * here / 0.83, over / 0.83, forth / 0.83);
  float patches = noise(vec2(x * 0.9, along * 0.33)) * 0.6 + noise(vec2(x * 3.1, along * 1.3) + 9.0) * 0.4;
  float lane = x < -SIDE ? x + SIDE * 2.0 : x;
  float tracks = stroke(abs(lane) - 0.78, 0.30);

  // The paint: the lines of the road, the words, and how worn they are.
  float paint = max(line(x, SIDE, 0.12, wide), line(x, -SIDE * 3.0, 0.12, wide));
  float yellow = line(x, -SIDE - 0.10, 0.11, wide) + line(x, -SIDE + 0.12, 0.11, wide);
  float chalk = 0.0, wear = 0.5;
  if (abs(x) < LANE * 0.5) {
    for (int i = 0; i < ${IN_SIGHT}; i++) {
      float v = (z - u_mark[i].x) / u_mark[i].y;
      if (v <= 0.0 || v >= 1.0) continue;
      vec2 found = word(vec2(x / LANE + 0.5, v), u_mark[i].z, u_mark[i].w, vec2(wide / LANE, deep / u_mark[i].y), z);
      paint = found.x;
      chalk = found.y;
      wear = u_mark[i].w;
    }
  }
  float rubbed = tile.a * 0.55 + fine.a * 0.25 + 0.10;
  float worn = smoothstep(0.17, 0.42, rubbed + (patches - 0.5) * 0.34 + (1.0 - tracks) * 0.10 - wear * 0.24);
  worn = mix(worn, 0.86, smoothstep(6.0, 22.0, z));

  // It has just stopped raining: there is a film of water everywhere, and more of it in the ruts and wherever the road sinks.
  float basin = noise(vec2(x * 0.42 + 7.0, along * 0.13)) * 0.60 + noise(vec2(x * 1.30, along * 0.41 + 5.0)) * 0.28 + tracks * 0.15 - (rubbed - 0.5) * 0.30;
  float wet = 0.52 + 0.48 * smoothstep(0.16, 0.50, basin), pool = smoothstep(0.47, 0.62, basin);

  // Past the asphalt, earth and grass.
  float tufts = noise(vec2(x * 5.0, along * 2.2)) * 0.6 + noise(vec2(x * 17.0, along * 6.0)) * 0.4;
  float verge = smoothstep(-0.10, 0.10, max(x - BANK + 0.12, LEFT - x) - (tufts - 0.5) * 0.35);
  wet *= 1.0 - verge;
  pool *= 1.0 - verge;

  // The slope of each grain against a light that comes from behind and almost level with the road.
  vec2 slope = ((tile.rg - 0.5) * 0.9 + (fine.rg - 0.5) * 1.3) * (1.0 - pool * 0.97) * (1.0 - wet * 0.45);
  float grain = clamp(1.0 - slope.y * 2.4 - slope.x * ray.x * 1.4, 0.10, 2.8);
  float level = mix(grain, 1.0, 0.62) * (1.0 + 0.5 * smoothstep(4.0, 24.0, z));
  vec3 tar = vec3(0.098, 0.095, 0.092) * (0.30 + tile.b * 0.95 + (fine.b - 0.4) * 0.5) * (0.78 + patches * 0.45) * (1.0 - tracks * 0.18) * mix(1.0, 0.36, wet);
  if (verge > 0.0) tar = mix(tar, soil(textureGrad(u_verge, here / 4.0, over / 4.0, forth / 4.0).r, smoothstep(0.35, 0.65, tufts * 0.6 + patches * 0.5)), verge);
  // Between the road and the mountain, a ditch of concrete: two slopes that meet, stained where the water runs.
  float inside = (x - DITCH) / (BANK - DITCH - 0.1);
  if (inside > 0.0 && inside < 1.0) {
    float bottom = abs(inside - 0.55), joint = line(fract(along / 3.0) * 3.0, 1.5, 0.03, deep);
    float edges = smoothstep(0.0, wide * 2.0 + 0.03, inside) * smoothstep(1.0, 0.9, inside);
    vec3 concrete = vec3(0.27, 0.262, 0.245) * (0.45 + tile.b * 0.75) * (0.55 + patches * 0.6) * mix(0.42, 1.0, smoothstep(0.03, 0.30, bottom + (tufts - 0.5) * 0.12)) * (1.0 - joint * 0.6);
    tar = mix(tar, concrete * (inside < 0.55 ? 0.70 : 1.15), edges * (1.0 - verge));
    wet = mix(wet, smoothstep(0.20, 0.02, bottom), edges);
    pool = mix(pool, smoothstep(0.09, 0.02, bottom) * 0.9, edges);
  }
  float dry = 1.0 - pool * 0.55;
  vec3 surface = tar * mix(grain, 1.0, verge * 0.6);
  vec3 open = tar;
  // Tiny glass beads in the paint send the light back to where it came from.
  vec3 white = vec3(0.80, 0.80, 0.77), amber = vec3(0.86, 0.43, 0.02);
  surface = mix(surface, white * level * dry, paint * worn);
  surface = mix(surface, amber * level * dry, min(yellow, 1.0) * worn);
  surface = mix(surface, vec3(0.70, 0.72, 0.74) * grain, chalk * smoothstep(0.20, 0.50, tile.b) * 0.85);
  open = mix(mix(mix(open, white * 0.55, paint * worn), amber * 0.5, min(yellow, 1.0) * worn), vec3(0.45), chalk * smoothstep(0.20, 0.50, tile.b) * 0.85);

  // Around the vehicle, how much sky gets to the road, and how much light from its tail lamps, that its bumper hides from what is under it.
  float past = z - ahead.x;
  vec2 around = vec2(x - body.w - closer.z * past, past);
  vec2 spot = vec2((around.x + 1.8) / 3.6 * 96.0 + 0.5, (around.y + 3.6) / 8.4 * 210.0 + 0.5) / vec2(97.0, 211.0);
  float inside_ = smoothstep(1.8, 1.3, abs(around.x)) * smoothstep(-3.6, -2.4, past) * smoothstep(4.8, 4.3, past);
  vec2 footprint = inside_ > 0.0 ? textureLod(u_footprint, spot, 0.0).rg : vec2(1.0, 0.0);
  float sky = mix(1.0, footprint.r, inside_), red = footprint.g * footprint.g * inside_;
  float foot = 1.0 - 0.55 * exp(-abs(x - BANK) / 0.22) - 0.30 * exp(-abs(x - DITCH) / 0.10);
  vec2 ours = beams(x, z) * let_by(x, z);
  vec3 colour = surface * (ours.x + ours.y) * mix(1.0, sky, 0.90) * HEADLIGHT * 2.1 + open * skylight() * sky * sky * foot;
  colour += open * beyond(x, past - 3.3) * HEADLIGHT * 3.4 * (1.0 - DAWN);
  float risen = smoothstep(0.60, 1.0, DAWN);
  if (risen > 0.0) colour += open * SUNLIGHT * risen * 1.25 * clamp(1.0 + slope.y * 2.6, 0.1, 2.6) * (1.0 - hidden(x, -past)) * exp(-x * x * 0.012);
  colour += tar * red * (TAIL * (0.5 + light.z * 1.6) + vec3(1.0, 0.93, 0.80) * light.w * 4.0) * 2.4;

  // What the wet road mirrors: sharp in the puddles, spread by each grain elsewhere, and always longer than wide.
  float cosine = down / length(vec3(ray, 1.0));
  float fresnel = 0.02 + 0.98 * pow(1.0 - cosine, 5.0);
  float rough = mix(mix(0.55, 0.22, wet), 0.05, pool);
  vec2 there = vec2(v_at.x / stage.x, 1.0 - (v_at.y - HORIZON) / (stage.y - HORIZON)) + vec2(slope.x * 0.018, slope.y * 0.06);
  // Whatever touches the road is mirrored sharply by it, and the further it is, the more it spreads.
  float joined = max(smoothstep(0.0, 0.42, -past / ahead.x), smoothstep(0.66, 0.86, abs(x - body.w)));
  float spreads = rough * mix(0.28, 1.0, joined);
  float level_ = spreads * 7.5, spread = spreads * 0.13;
  vec3 mirror = textureLod(u_water, there, level_).rgb * 0.46
    + textureLod(u_water, there + vec2(0.0, spread), level_ + 0.6).rgb * 0.27 + textureLod(u_water, there - vec2(0.0, spread), level_ + 0.6).rgb * 0.27;
  float day = smoothstep(0.60, 0.70, DAWN);
  if (day > 0.0) {
    // The sun is so bright that even the grains that hardly face it give it back: its disc becomes a trail that comes to us.
    float apart = max(spread * ${GLARE.step.toFixed(2)}, ${GLARE.least}), soft = log2(apart * float(textureSize(u_water, 0).y));
    float glow = GLOW * (1.0 - 0.7 * USED), trail = 0.0;
    for (int i = -4; i <= 4; i++) trail += max(textureLod(u_water, there + vec2(0.0, float(i) * apart), soft).g - glow, 0.0) * exp(-float(i * i) * 0.14);
    // Where the vehicle is mirrored, it is before the sun.
    mirror += DISC * day * (trail * 0.16 * mix(0.2, 1.0, joined) * clamp(1.0 + slope.y * 2.6, 0.3, 2.2) - max(mirror.g - glow, 0.0));
  }
  // Under the car, what the water looks at is its floor.
  mirror *= mix(1.0, smoothstep(0.05, 0.75, sky), smoothstep(-0.25, 0.05, past));
  float shiny = fresnel * mix(0.24, 1.0, wet) * (1.0 - verge) * (1.0 - min(paint + yellow, 1.0) * worn * 0.55 * (1.0 - pool));
  colour = colour * (1.0 - shiny) + mirror * shiny;

  // The nearest reflective stud, on the side of the lane that is closer.
  float at = (floor(along / STUDS) + 0.5) * STUDS - drive.x;
  if (at > 1.5) {
    float s = x < 0.0 ? -SIDE + 0.01 : SIDE + 0.12;
    vec2 centre = vec2((s - drive.y + drive.w * at * at) / at * FOCAL + stage.x * 0.5, HORIZON + (EYES - 0.02) / at * FOCAL);
    float size = max(0.045 / at * FOCAL, 0.8);
    vec2 away = abs(v_at - centre) / vec2(size, size * 0.45 + drive.z * FOCAL * EYES / (at * at) * 0.4);
    float shine = smoothstep(1.3, 0.7, max(away.x, away.y)) + 0.12 * exp(-length(away) * 1.1);
    colour += (x < 0.0 ? vec3(1.0, 0.55, 0.08) : vec3(1.0, 0.95, 0.85)) * shine * (0.35 + HIGH * 1.6) * smoothstep(3.5, 9.0, at) * smoothstep(120.0, 30.0, at) * 1.4 * (1.0 - DAWN * 0.8);
  }
  colour = mix(colour, haze(ray.x + far.y), 1.0 - exp(-z * z / mix(16000.0, 5200.0, DAWN)));
  o_colour = seen(colour, cover);
}`;

/** Height of the bank, cut into the mountain: how far up its steep part, and then how far across the flat one, where the trees are. */
export const CUT = `
float cut(float steep, float flat_) { return steep * steep * 1.1 + steep * 1.5 + flat_ * 1.3; }
`;

/** Things that go along the road: the bank on the left and the guard rail on the right. */
export const ALONG = `${SCENE}
/** Metres ahead, and from the foot to the top. */
layout(location = 0) in vec2 a_spot;
uniform int u_kind;
out vec3 v_spot;
out float v_rise;
uniform sampler2D u_chance;
${PLACE}${CUT}
float bump(vec2 p) {
  vec2 f = fract(p);
  return textureLod(u_chance, (floor(p) + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0, 0.0).x - 0.5;
}
void main() {
  float z = a_spot.x, rise = a_spot.y, along = z + drive.x;
  vec3 at = vec3(${ROAD.rail.toFixed(2)}, rise * 0.86, z);
  if (u_kind == 1) {
    float steep = min(rise * 1.7, 1.0), flat_ = max(rise - 0.59, 0.0) / 0.41;
    at.x = ${ROAD.bank.toFixed(2)} - 0.15 + steep * 2.1 + flat_ * 7.0 + bump(vec2(along * 0.22, rise * 3.0)) * 1.2 * steep;
    at.y = cut(steep, flat_) + (bump(vec2(along * 0.31 + 9.0, rise * 4.0)) * 1.1 + bump(vec2(along * 1.3, rise * 9.0)) * 0.35) * steep;
  }
  v_spot = at;
  v_rise = rise;
  gl_Position = place(at);
}`;

export const BANK = `${SCENE}
uniform sampler2D u_verge;
in vec3 v_spot;
in float v_rise;
out vec4 o_colour;
${LIGHT}${SKYLIGHT}
void main() {
  vec2 at = vec2(v_spot.z + drive.x, v_spot.y * 1.25 + v_spot.x * 0.6);
  float tone = texture(u_verge, at / 3.4).r, rough = texture(u_verge, at.yx / 1.1).r;
  // Each clod and each root has a side that looks at us, and the lamps only reach that one.
  float facing = (tone - texture(u_verge, at / 3.4 + vec2(0.010, 0.004)).r) * 3.2 + (rough - texture(u_verge, at.yx / 1.1 + vec2(0.004, 0.016)).r) * 2.6;
  float tufts = noise(at * vec2(2.3, 3.9));
  float green = smoothstep(0.34, 0.60, tufts * 0.45 + tone * 0.35 + noise(at * 0.6) * 0.30);
  vec3 earth = soil(tone * 0.75 + rough * 0.45 - 0.08, green);
  float relief = clamp(0.42 + facing * 1.5, 0.03, 1.9) * (0.35 + rough * 0.9);
  vec3 colour = earth * (lamps(v_spot) * relief * HEADLIGHT * 3.4 + skylight() * (0.35 + v_rise * 0.5) * clamp(1.0 + facing * 0.8, 0.3, 1.7));
  float across = (v_spot.x - drive.y) / v_spot.z;
  colour = mix(colour, haze(across + far.y), 1.0 - exp(-v_spot.z * v_spot.z / mix(16000.0, 5200.0, DAWN)));
  o_colour = seen(colour, over(v_spot.y, v_spot.z) * smoothstep(${ROAD.end.toFixed(1)}, ${(ROAD.end * 0.72).toFixed(1)}, v_spot.z));
}`;

export const RAIL = `${SCENE}
in vec3 v_spot;
in float v_rise;
out vec4 o_colour;
${LIGHT}${SKYLIGHT}
const float BOTTOM = 0.43, TALL = 0.31, POSTS = 3.81;
void main() {
  float z = v_spot.z, tall = v_spot.y, along = z + drive.x;
  float pixel = z / (FOCAL * lens.w), beside = max(drive.y - v_spot.x, 0.3);
  // Along the rail, a pixel covers more the more it is seen from its end.
  float stretch = pixel * z / beside + drive.z;
  float up = (tall - BOTTOM) / TALL;
  float beam = smoothstep(-pixel, pixel, tall - BOTTOM) * smoothstep(-pixel, pixel, BOTTOM + TALL - tall);
  float post = abs(fract(along / POSTS) - 0.5) * POSTS;
  float foot = smoothstep(stretch, -stretch, post - 0.065) * min(1.0, 0.13 / stretch) * step(tall, BOTTOM + TALL * 0.5);
  float cover = max(beam, foot) * over(tall, z);
  if (cover <= 0.004) { o_colour = vec4(0.0); return; }
  // The bent steel turns its face up and down twice.
  float tilt = 1.05 * sin(up * 12.566) * smoothstep(0.0, 0.08, up) * smoothstep(1.0, 0.92, up);
  float reach = lamps(v_spot) * 3.0;
  vec2 way = vec2(beside, 0.65 - tall) / z;
  float facing = max(cos(tilt) * way.x + sin(tilt) * way.y, 0.0) * 1.5 + 0.05 + 0.10 * max(-sin(tilt), 0.0);
  float dirt = 0.62 + 0.38 * noise(vec2(along * 1.7, tall * 9.0)) - 0.30 * smoothstep(0.35, 0.0, up) * noise(vec2(along * 0.6, 4.0));
  float splice = 1.0 - 0.45 * smoothstep(stretch + 0.015, 0.0, abs(post - 0.24)) * min(1.0, 0.03 / stretch);
  vec3 steel = vec3(0.42, 0.43, 0.44) * dirt * splice * (reach * facing * HEADLIGHT + skylight() * (0.45 - 0.42 * sin(tilt)));
  steel += SUNLIGHT * smoothstep(0.55, 1.0, DAWN) * pow(max(-sin(tilt), 0.0), 3.0) * 0.30 * exp(-beside / z * 2.0);
  // Every other post carries a reflector, in the fold of the steel.
  float mark = smoothstep(stretch, -stretch, abs(fract(along / POSTS / 2.0) - 0.25) * POSTS * 2.0 - 0.055) * min(1.0, 0.11 / stretch) * smoothstep(pixel, -pixel, abs(up - 0.5) * TALL - 0.035);
  steel = mix(steel, vec3(1.0, 0.42, 0.02) * (reach * 5.0 + 0.02 + DAWN * 0.1), mark);
  vec3 wood = vec3(0.16, 0.155, 0.15) * (reach * 0.16 * HEADLIGHT + skylight() * 0.25);
  vec3 colour = mix(wood, steel, beam);
  colour = mix(colour, haze(far.y - beside / z), 1.0 - exp(-z * z / mix(16000.0, 5200.0, DAWN)));
  o_colour = seen(colour, cover);
}`;
