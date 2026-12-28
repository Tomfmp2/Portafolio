import { CHANCE } from "@/lib/gl";
import { BEAMS, SKYLIGHT } from "./ground";
import { DRIVEN, LIGHT, PLACE, SCENE } from "./scene";

/** The light that reaches the car ahead: from the sky, from our lamps and from its own. */
export const LIT = `
vec3 ambience() { return mix(vec3(0.0085, 0.0112, 0.0200), vec3(0.150, 0.145, 0.200), smoothstep(0.0, 0.7, DAWN)); }
/** The low beams stop at the height of our own lamps, but for our side, where they climb: past that line there is only what the road sends back. */
vec3 ourLamps(vec2 spot) {
  float low = mix(0.20, 1.0, smoothstep(0.16, -0.12, spot.y - 0.86 - max(spot.x + 0.15, 0.0) * 0.27));
  // Whiter than on the road, or the paint would lose its colour.
  return mix(HEADLIGHT, vec3(1.0, 0.97, 0.90), 0.75) * (1.15 * low + HIGH * 1.6) / (1.0 + ahead.x * ahead.x / 190.0);
}
/** On film a lamp is only as bright as the paper; the wet road gets to see how strong it really is. */
float strength() { return (1.0 + light.z * 2.2) * (IN_WATER ? 9.0 : 1.0); }
`;

/** Every point of the car, with the light that was worked out for it: how much sky it sees, what it gets from its tail lamps and from the one of its plate, and how much of ours is not in the shadow of something else. */
export const RENAULT_AT = `${SCENE}
layout(location = 0) in vec3 a_at;
layout(location = 1) in vec2 a_kind;
layout(location = 2) in vec2 a_facing;
layout(location = 3) in vec4 a_baked;
out vec3 v_car, v_way, v_facing;
out vec4 v_baked;
flat out int v_kind;
${PLACE}${DRIVEN}
vec3 unfolded(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  float t = max(-n.z, 0.0);
  n.xy += vec2(n.x >= 0.0 ? -t : t, n.y >= 0.0 ? -t : t);
  return normalize(n);
}
void main() {
  v_car = a_at / 4096.0;
  v_kind = int(a_kind.x);
  v_baked = vec4(a_baked.x, a_baked.yz * a_baked.yz * vec2(0.75, 1.5), a_baked.w);
  // Its plate is what everything is measured from: the bodywork starts just behind it.
  vec3 facing = unfolded(a_facing), at = v_car + vec3(0.0, 0.0, 0.005);
  // The wheels stay on the road; everything else hangs from the springs.
  if (a_kind.y < 0.5) {
    at = carried(at);
    facing += vec3(-body.z * facing.y, body.z * facing.x + body.y * facing.z, -body.y * facing.y);
  }
  at = driven(at);
  // The road turns and falls, and the car with it.
  float turned = 2.0 * drive.w * at.z + closer.z, fallen = 2.0 * FALLS * max(at.z - CREST, 0.0);
  v_facing = vec3(facing.xy, facing.z - turned * facing.x + fallen * facing.y);
  v_way = vec3(at.x - drive.y + drive.w * at.z * at.z, at.y - drop(at.z) + (IN_WATER ? EYES : -EYES), at.z);
  gl_Position = place(at);
  gl_Position.z = depth(at.z);
}`;

/**
 * The car ahead, layer by layer, as it is painted in a workshop: the material, the light that falls on it,
 * the varnish over the paint, what everything around leaves on that varnish, the rain, and its lamps.
 */
export const RENAULT = `${SCENE}
in vec3 v_car, v_way, v_facing;
in vec4 v_baked;
flat in int v_kind;
out vec4 o_colour;
${LIGHT}${SKYLIGHT}${BEAMS}${LIT}
const int PAINT = 0, CHROME = 1, BLACK = 2, RUBBER = 3, STEEL = 4, TRIM = 5, CLOTH = 6, LINING = 7, TAIL_LENS = 8, TURN_LENS = 9, REFLECTOR = 10, GLASS = 11, WHITE = 12, CLOTHES = 13, HAIR = 14;
const float PI = 3.14159265;
/** Sky blue, as so many of them were: the yellow plate stands out from it. */
const vec3 PAINTED = vec3(0.075, 0.300, 0.440);
/** The moon is behind us, high over the valley. */
const vec3 MOON_WAY = vec3(-0.545, 0.690, -0.476);

float grains(float facing, float rough) {
  float a2 = rough * rough, f = (facing * a2 - facing) * facing + 1.0;
  return a2 / (PI * f * f);
}
float masked(float seen_, float lit, float rough) {
  return 0.5 / (lit * (seen_ * (1.0 - rough) + rough) + seen_ * (lit * (1.0 - rough) + rough) + 1e-5);
}
/** How much more is mirrored at a glancing angle. */
float glance(float facing) { float f = 1.0 - clamp(facing, 0.0, 1.0); return f * f * f * f * f; }
vec3 fresnel(float facing, vec3 f0) { float f = glance(facing); return f + f0 * (1.0 - f); }

/** What there is around the car, as its bodywork mirrors it: the sky, the town to the left, the mountain to the right, and the road that our lamps light. */
vec3 around(vec3 way, float rough) {
  float flat_ = max(length(way.xz), 0.05), up = way.y / flat_, front = way.z / flat_, side = way.x / flat_;
  float blue = smoothstep(0.0, 0.45, DAWN), gold = smoothstep(0.25, 1.0, DAWN), rise = max(up, 0.0);
  float forward = smoothstep(-0.35, 0.85, front);
  vec3 sky = mix(vec3(0.0300, 0.0440, 0.0880), vec3(0.0100, 0.0160, 0.0400), smoothstep(0.0, 1.2, rise));
  sky += vec3(0.1700, 0.0860, 0.0340) * exp(-rise * 5.0 - (side + 0.35) * (side + 0.35) * 1.2) * (0.25 + 0.75 * forward) * (1.0 - blue * 0.6);
  sky = mix(sky, mix(vec3(0.090, 0.105, 0.170), vec3(0.040, 0.060, 0.130), smoothstep(0.0, 1.2, rise)), blue);
  sky += (vec3(0.42, 0.135, 0.125) * exp(-rise * 2.2 - side * side * 0.45) * 0.7 + vec3(1.15, 0.36, 0.070) * exp(-rise * 3.4 - side * side * 1.1) * gold * 1.5) * gold * forward;
  sky += vec3(0.13, 0.075, 0.085) * exp(-rise * 1.6) * gold * (1.0 - forward);
  sky *= 0.72 + 0.56 * noise(vec2(side * 2.6 + front, rise * 4.0) * (1.0 + 2.0 * step(rough, 0.2)) + 3.0);
  // The town is a string of lamps, that runs along the bodywork when it turns.
  float string_ = stroke(up + 0.01, 0.030 + rough * 0.25) * smoothstep(0.55, -0.25, side) * smoothstep(-0.55, 0.15, front);
  float lamp = noise(vec2(atan(way.x, way.z) * 34.0 + far.y * 34.0, up * 40.0));
  sky += vec3(1.0, 0.62, 0.30) * string_ * mix(0.35, smoothstep(0.55, 0.95, lamp) * 3.2, smoothstep(0.30, 0.08, rough)) * 0.55 * (1.0 - smoothstep(0.30, 0.85, DAWN));
  float hill = smoothstep(0.10, -0.06, up - 0.75 * smoothstep(0.0, 0.8, side) - (noise(vec2(side * 9.0, front * 9.0)) - 0.5) * 0.16);
  sky = mix(sky, vec3(0.0050, 0.0062, 0.0050) + skylight() * 0.10, hill * smoothstep(-0.05, 0.25, side));
  if (up > 0.12 + rough) return sky;
  // The road: what our lamps leave on it, its lines, and the shade under the car.
  float away = max(v_way.y + (IN_WATER ? -EYES : EYES), 0.02) / max(-way.y, 0.02);
  vec2 on = vec2(v_way.x + drive.y, v_way.z) + way.xz * min(away, 30.0);
  float beyond_ = on.y - ahead.x;
  float under = smoothstep(0.95, 0.55, abs(on.x - body.w)) * smoothstep(-0.25, 0.25, beyond_) * smoothstep(3.9, 3.3, beyond_);
  float lines = smoothstep(0.10, 0.03, abs(on.x - 1.92)) + 0.6 * smoothstep(0.16, 0.05, abs(on.x + 1.92));
  vec2 ours = beyond_ < 0.0 ? beams(on.x, on.y) : vec2(0.0);
  vec3 road = (vec3(0.060) + lines * vec3(0.55, 0.50, 0.40)) * (skylight() * 1.2 + (ours.x + ours.y) * HEADLIGHT * 2.6) * (1.0 - under * 0.92);
  return mix(road, sky, smoothstep(-0.03 - rough * 0.5, 0.03 + rough * 0.5, up));
}

/** Drops of rain on the bodywork: which way each one leans, how much of it is water and how high it is. */
vec4 drops(vec2 p, float size) {
  p /= size;
  // Each column starts at a different height, so that they are never seen to be in rows.
  p.y += fract(floor(p.x) * 0.618);
  vec2 cell = floor(p), at = fract(p) - 0.5;
  vec4 chance = texelFetch(u_chance, ivec2(cell) & ${CHANCE - 1}, 0);
  // Large ones hang a little: longer than wide, and fuller at the bottom.
  float r = 0.10 + 0.28 * chance.z * chance.z;
  vec2 from = (at - (chance.xy - 0.5) * (0.9 - 2.0 * r)) * vec2(1.0, 0.82);
  float d = length(from) / r;
  return d < 1.0 && chance.w > 0.38 ? vec4(from / r * (0.35 + 0.65 * d * d), smoothstep(1.0, 0.86, d), 1.0 - d * d) : vec4(0.0);
}

/** A light on the material and, over it, on the varnish. */
struct Shine { vec3 on; vec3 off; };
void shine(inout Shine s, vec3 n, vec3 coated, vec3 v, vec3 way, vec3 strong, vec3 f0, float rough, float coat, float smooth_) {
  float lit = max(dot(n, way), 0.0);
  vec3 h = normalize(v + way);
  float seen_ = max(dot(n, v), 1e-3), half_ = max(dot(v, h), 0.0);
  float varnish = (0.04 + 0.96 * glance(half_)) * coat;
  s.on += strong * lit * (1.0 - varnish);
  // Under the varnish, paint has no shine of its own to speak of.
  float bare = smoothstep(0.95, 0.30, coat);
  if (bare > 0.0) s.off += strong * bare * lit * grains(max(dot(n, h), 0.0), rough) * masked(seen_, lit, rough) * fresnel(half_, f0) * (1.0 - varnish) * PI;
  if (coat > 0.0) s.off += strong * max(dot(coated, way), 0.0) * grains(max(dot(coated, h), 0.0), smooth_) * 0.25 / max(half_ * half_, 0.05) * varnish * PI;
}

void main() {
  vec3 v = -normalize(v_way), n = normalize(v_facing);
  float facing = dot(n, v);
  // The back of a sheet, or an edge that is just turning away.
  if (facing < -0.15) n = -n;
  // The wing mirrors are turned to their driver: straight back, they would give us our own lamps.
  if (v_kind == CHROME && abs(v_car.x) > 0.6 && v_car.z > 1.0 && n.z < -0.8) n = normalize(n - vec3(sign(v_car.x) * 0.42, 0.0, 0.0));
  facing = dot(n, v);
  if (facing < 0.02) n = normalize(n + v * (0.02 - facing));
  float open = v_baked.x, pixel = ahead.x / (FOCAL * lens.w);

  vec3 colour = vec3(0.012), f0 = vec3(0.04);
  float rough = 0.40, coat = 0.0, metal = 0.0;
  if (v_kind == PAINT) { colour = PAINTED; rough = 0.42; coat = 1.0; }
  else if (v_kind == CHROME) { colour = vec3(0.0); f0 = vec3(0.56, 0.57, 0.58); rough = 0.13; metal = 1.0; }
  // The bumpers are of grey plastic; everything else that is black is paint or rubber.
  else if (v_kind == BLACK) { colour = v_car.y < 0.47 ? vec3(0.052, 0.054, 0.058) : vec3(0.014, 0.014, 0.015); rough = 0.38; coat = 0.6; }
  else if (v_kind == RUBBER) {
    colour = vec3(0.016, 0.016, 0.017);
    rough = 0.66;
    coat = 0.35;
    // The tread: grooves around it and cuts across, that become one when it spins.
    if (abs(abs(v_car.x) - 0.611) < 0.055 && v_car.y < 0.5) {
      float groove = smoothstep(0.0045, 0.0025, abs(abs(abs(v_car.x) - 0.611) - 0.021));
      float turn = atan(v_car.z - 0.588, v_car.y - 0.2545) * 34.0 + closer.w * 34.0 + sign(abs(v_car.x) - 0.611) * 1.4;
      float cuts = smoothstep(0.55, 0.9, sin(turn)) * (1.0 - smoothstep(0.0, 0.35, drive.z));
      colour *= 1.0 - 0.85 * max(groove, cuts * 0.8);
      coat *= 1.0 - max(groove, cuts);
    }
  }
  else if (v_kind == STEEL) { colour = vec3(0.10, 0.10, 0.105); rough = 0.5; }
  else if (v_kind == TRIM) { colour = vec3(0.08); f0 = vec3(0.32); rough = 0.36; metal = 0.6; }
  else if (v_kind == CLOTH) { colour = vec3(0.120, 0.020, 0.020); rough = 0.95; }
  else if (v_kind == LINING) { colour = vec3(0.34, 0.33, 0.30); rough = 0.95; }
  else if (v_kind == TAIL_LENS) { colour = vec3(0.30, 0.004, 0.003); rough = 0.14; coat = 1.0; }
  else if (v_kind == TURN_LENS) { colour = vec3(0.50, 0.105, 0.004); rough = 0.14; coat = 1.0; }
  else if (v_kind == REFLECTOR) { colour = vec3(0.34, 0.006, 0.004); rough = 0.14; coat = 1.0; }
  else if (v_kind == WHITE) { colour = vec3(0.70); rough = 0.5; }
  else if (v_kind == CLOTHES) { colour = vec3(0.045, 0.050, 0.070); rough = 0.95; }
  else if (v_kind == HAIR) { colour = vec3(0.016, 0.011, 0.008); rough = 0.70; }
  else if (v_kind == GLASS) { colour = vec3(0.0); coat = 1.0; rough = 0.3; }
  bool outside = v_kind == PAINT || v_kind == CHROME || v_kind == BLACK || v_kind == GLASS || v_kind == RUBBER || v_kind >= TAIL_LENS && v_kind <= REFLECTOR;

  // Nothing that has been on the road is clean: the wheels leave mud on the bodywork, thicker towards the ground, and it dulls the varnish.
  float smooth_ = 0.075;
  if (v_kind == PAINT || v_kind == CHROME || v_kind == BLACK) {
    float cloud = noise(v_car.xy * vec2(7.0, 5.0) + v_car.z * 6.0) * 0.6 + noise(v_car.xy * 31.0 + v_car.z * 23.0) * 0.4;
    float dust = clamp(smoothstep(0.66, 0.22, v_car.y + (cloud - 0.5) * 0.34) * 0.60 + (cloud - 0.45) * 0.12, 0.0, 1.0);
    colour = mix(colour, vec3(0.085, 0.070, 0.055), dust * (v_kind == PAINT ? 0.55 : 0.30));
    f0 *= 1.0 - dust * 0.55;
    rough = mix(rough, 0.80, dust);
    coat *= 1.0 - dust * 0.60;
    smooth_ += dust * 0.16;
  }
  // A curve that fits in one pixel shines as if it were rough: otherwise it would sparkle.
  vec3 across = dFdx(n), along = dFdy(n);
  float bent = min(dot(across, across) + dot(along, along), 0.36) * 0.5;
  // The varnish is never as flat as glass, and it has been raining on it.
  vec3 coated = n;
  float wet = 0.0;
  if (coat > 0.0 && outside && pixel < 0.0026) {
    vec3 side = abs(n);
    vec2 p = side.x > 0.75 ? v_car.zy : side.y > 0.75 ? v_car.xz : v_car.xy;
    vec3 u = side.x > 0.75 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), w = side.y > 0.75 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
    float close = smoothstep(0.0026, 0.0010, pixel);
    if (v_kind == PAINT) coated = normalize(n + vec3(noises(p * 95.0).xy - 0.5, 0.0) * 0.014 * close);
    vec4 large = drops(p, 0.0165), small = drops(p + 3.7, 0.0068);
    vec4 drop_ = large.z > 0.0 ? large : small * vec4(1.0, 1.0, 0.8, 0.5);
    wet = drop_.z * close;
    if (wet > 0.0) {
      coated = normalize(mix(coated, n + (u * drop_.x + w * drop_.y) * 0.85, wet));
      smooth_ = mix(smooth_, 0.05, wet);
      coat = mix(coat, 1.0, wet);
      // Each drop is a lens: it gathers the light at the end that is away from it, and leaves its other edge dark.
      colour *= 1.0 + wet * (-drop_.y * 0.75 - 0.22 + 0.25 * drop_.w);
    }
  }
  rough = sqrt(min(rough * rough + bent, 1.0));
  smooth_ = sqrt(min(smooth_ * smooth_ + bent, 1.0));
  float a = rough * rough, b = max(smooth_ * smooth_, 0.004);

  Shine s = Shine(vec3(0.0), vec3(0.0));
  // Our beams are brighter in the middle, just under where they are cut, and old lenses leave streaks on what they light.
  vec2 spot = v_car.xy;
  float heart = 0.50 + 0.75 * exp(-(spot.x * spot.x) / 0.62 - (spot.y - 0.58) * (spot.y - 0.58) / 0.16);
  vec3 beam_ = ourLamps(spot) * heart * (0.93 + 0.14 * noise(vec2(spot.x * 11.0, spot.y * 2.0))) * (v_kind >= TAIL_LENS && v_kind <= REFLECTOR ? 1.0 : v_baked.w);
  if (!outside) beam_ *= 0.62;
  for (float side = -1.0; side < 2.0; side += 2.0) {
    vec3 to = vec3(side * 0.62, 0.66 + (IN_WATER ? EYES : -EYES), 0.0) - v_way;
    shine(s, n, coated, v, normalize(to), beam_ * 0.5, f0, a, coat, b);
  }
  float night = 1.0 - smoothstep(0.0, 0.55, DAWN);
  if (night > 0.0 && outside && n.y > 0.1) shine(s, n, coated, v, MOON_WAY, vec3(0.060, 0.082, 0.135) * night * smoothstep(0.10, 0.75, open), f0, a, coat, b);

  // What comes from everywhere: the sky from above, and from below what our lamps leave on the road.
  float level = n.y * 0.5 + 0.5;
  vec2 bounced = beams(v_car.x, ahead.x - 1.4);
  vec3 floor_ = vec3(0.075) * (skylight() + (bounced.x + bounced.y) * HEADLIGHT * 2.4) * smoothstep(1.5, 0.0, v_car.y) * (n.z < 0.0 ? 1.0 : 0.25);
  vec3 spread = mix(floor_, ambience() * 1.25, level * level * (3.0 - 2.0 * level)) * open;
  vec3 result = colour * (s.on + spread + TAIL * strength() * v_baked.y * 1.7 / (IN_WATER ? 3.0 : 1.0) + vec3(1.0, 0.84, 0.62) * v_baked.z * 0.85 * (1.0 - DAWN * 0.7)) * (1.0 - metal);

  // And what is mirrored: by the material and, sharper, by the varnish.
  vec3 back = reflect(-v, n), over_ = reflect(-v, coated);
  float hidden_ = clamp(pow(max(dot(n, v), 0.0) + open, exp2(-16.0 * a - 1.0)) - 1.0 + open, 0.0, 1.0);
  float covered = (0.04 + 0.96 * glance(dot(coated, v))) * coat;
  // Seen from the front, varnish mirrors one part in twenty-five: at night there is nothing to be seen in it.
  vec3 mirrored = covered > 0.055 || DAWN > 0.0 && covered > 0.0 ? around(over_, smooth_) * covered : vec3(0.0);
  if (metal > 0.0) mirrored += around(back, rough) * fresnel(max(dot(n, v), 0.0), f0) * (1.0 - 0.5 * rough);
  result += mirrored * mix(hidden_, 1.0, 0.15) + s.off;

  if (v_kind == GLASS) {
    // It lets most of the light through, and leaves on top what it mirrors.
    vec3 film_ = mirrored * 1.6 + s.off;
    o_colour = IN_WATER ? vec4(film_, 0.34) : vec4(film(film_), min(0.30 + covered * 0.7 + wet * 0.10, 1.0));
    return;
  }
  // Each lamp: a bulb behind ribs of coloured plastic. The ones that are off give our light back.
  vec2 from = vec2(abs(v_car.x) - ahead.y, v_car.y - ahead.z);
  if (v_kind == TAIL_LENS) {
    float bulb = exp(-dot(from, from) / 0.00042), body_ = 0.42 + 0.58 * pow(max(dot(n, v), 0.0), 1.6);
    result += TAIL * strength() * body_ * (0.75 + 2.6 * bulb) + vec3(1.0, 0.18, 0.05) * bulb * strength() * 0.35 + colour * beam_ * 1.1;
  } else if (v_kind == TURN_LENS) {
    result += colour * beam_ * 1.5 + vec3(1.0, 0.10, 0.01) * strength() * 0.05 * smoothstep(0.045, 0.0, from.y);
  } else if (v_kind == REFLECTOR) {
    float cells = noise(v_car.xy * 420.0);
    result += vec3(1.0, 0.020, 0.010) * beam_ * mix(0.55, 0.30 + 1.1 * cells * cells, smoothstep(0.003, 0.001, pixel));
  }
  o_colour = seen(result, over(v_car.y, ahead.x + v_car.z));
}`;

/** The car is drawn apart, with clean edges, and laid on the canvas. */
export const LAID = `#version 300 es
precision highp float;
uniform sampler2D u_layer;
uniform ivec2 u_from;
out vec4 o_colour;
void main() { o_colour = texelFetch(u_layer, ivec2(gl_FragCoord.xy) - u_from, 0); }`;

/** Something flat on the back of the car: metres from the road under its plate, left, bottom, right and top. */
export const ON_CAR = `${SCENE}
uniform vec4 u_frame;
out vec2 v_spot;
${PLACE}${DRIVEN}
void main() {
  v_spot = mix(u_frame.xy, u_frame.zw, vec2(gl_VertexID % 2, gl_VertexID / 2));
  vec3 at = driven(carried(vec3(v_spot, 0.0)));
  gl_Position = place(at);
  gl_Position.z = depth(at.z);
}`;

/** The plate, and the shadow that it leaves around. */
export const PLATE = `${SCENE}
uniform sampler2D u_sign;
/** Half its size, the height of its middle and the radius of its corners. */
uniform vec4 u_plate;
in vec2 v_spot;
out vec4 o_colour;
${LIGHT}${LIT}
void main() {
  vec2 on = v_spot - vec2(0.0, u_plate.z);
  vec2 away = abs(on) - u_plate.xy + u_plate.w;
  float d = length(max(away, 0.0)) + min(max(away.x, away.y), 0.0) - u_plate.w;
  float pixel = ahead.x / (FOCAL * lens.w) * 0.7;
  float metal = smoothstep(pixel, -pixel, d);
  vec3 paint = texture(u_sign, on / u_plate.xy * vec2(0.5, -0.5) + 0.5).rgb;
  paint *= paint;
  // Its own little lamp is over it.
  float lamp = exp(-length((on - vec2(0.0, u_plate.y)) / vec2(u_plate.x * 1.4, u_plate.y * 1.3)) * 1.4);
  vec3 colour = paint * (ambience() * 0.8 + ourLamps(v_spot) * 1.3 + vec3(1.0, 0.86, 0.66) * lamp * 0.34 + TAIL * 0.02 * strength());
  vec4 sign_ = seen(colour, metal);
  float shadow = 0.55 * exp(-max(d, 0.0) / 0.012);
  o_colour = vec4(sign_.rgb, sign_.a + shadow * (1.0 - sign_.a)) * over(v_spot.y, ahead.x);
}`;

/** The hole through which the plate of the last world can be seen. */
export const HOLE = `${SCENE}
uniform vec4 u_plate;
uniform float u_force;
in vec2 v_spot;
out vec4 o_colour;
void main() {
  vec2 away = abs(v_spot - vec2(0.0, u_plate.z)) - u_plate.xy + u_plate.w;
  float d = length(max(away, 0.0)) + min(max(away.x, away.y), 0.0) - u_plate.w;
  float pixel = ahead.x / (FOCAL * lens.w) * 0.7;
  o_colour = vec4(0.0, 0.0, 0.0, smoothstep(pixel, -pixel, d) * u_force);
}`;

/** What the light of a lamp does in damp air and inside a lens. */
export const HALO = `${SCENE}
in vec2 v_spot;
/** How strong the lamp is, and how much more while it brakes. */
uniform vec2 u_shine;
uniform vec2 u_centre;
out vec4 o_colour;
${LIGHT}
void main() {
  vec2 away = (v_spot - u_centre) / ahead.x;
  float r = length(away);
  // Braking makes the lamp brighter, not the air around it: a red veil would leave the car without its colour.
  float halo = (0.006 * exp(-r * 15.0) + 0.006 * exp(-abs(away.y) * 130.0 - abs(away.x) * 9.0)) * (1.0 + u_shine.y * 0.35) * (1.0 - 0.8 * DAWN) + 0.16 * exp(-r * 105.0) * (1.0 + u_shine.y) * (1.0 - 0.5 * DAWN);
  o_colour = shining(vec3(1.1, 0.03, 0.015) * u_shine.x * halo * smoothstep(0.42, 0.20, r) * over(u_centre.y, ahead.x));
}`;
