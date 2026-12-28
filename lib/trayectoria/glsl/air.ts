import { DRIVEN, LIGHT, PLACE, SCENE } from "./scene";
import { LIT } from "./vehicle";

/** A sheet of air that stands across the road, so many metres behind the plate of the car. */
export const VEIL_AT = `${SCENE}
uniform vec4 u_frame;
uniform float u_away;
out vec3 v_at;
${PLACE}${DRIVEN}
void main() {
  v_at = vec3(mix(u_frame.xy, u_frame.zw, vec2(gl_VertexID % 2, gl_VertexID / 2)), -u_away);
  gl_Position = place(driven(v_at));
}`;

/** The lamps of the car light the damp air in front of it: that is why its outline can be told from the night. */
export const MIST = `${SCENE}
in vec3 v_at;
out vec4 o_colour;
${LIGHT}
void main() {
  vec2 from = v_at.xy - vec2(0.0, 0.55);
  float cone = exp(-pow(abs(from.x) / 1.55, 1.7)) * exp(-pow(max(from.y, 0.0) / 0.80, 1.4)) * smoothstep(0.0, 0.55, v_at.y);
  float edge = smoothstep(5.2, 3.2, abs(v_at.x)) * smoothstep(3.4, 2.0, v_at.y);
  float cloud = 0.72 + 0.56 * noise(vec2(v_at.x * 0.9 + drive.x * 0.35, v_at.y * 1.3));
  o_colour = shining(HEADLIGHT * 0.075 * cone * edge * cloud * (1.0 - DAWN * 0.9) / (1.0 + ahead.x * ahead.x / 900.0));
}`;

/**
 * The water that the wheels throw, and the smoke of the exhaust: both are only seen where a lamp lights them.
 * Each point of the canvas walks through the air behind the car and adds up what it finds.
 */
export const VEIL = `${SCENE}
/** How much water and how much smoke, from 0 to 1. */
uniform vec2 u_force;
uniform float u_time;
out vec4 o_colour;
${LIGHT}${LIT}
const int STEPS = 8;
/** Metres behind the plate where the walk starts and ends. */
const float FROM = -0.30, TO = 2.1;
float cloud(vec2 p) { return noise(p) * 0.62 + noise(p * 2.7 + 7.0) * 0.38; }

/** Two fans, one behind each wheel, that open and rise as they are left behind, until the air between them is full too. */
float water(vec3 at) {
  float aged = at.z + 0.55, wide = 0.12 + 0.30 * aged, tall = 0.13 + 0.25 * aged;
  float aside = abs(at.x) - 0.62 - 0.12 * aged;
  float fan = exp(-aside * aside / (wide * wide)) + 0.40 * smoothstep(0.80, 0.30, abs(at.x)) * smoothstep(0.3, 1.5, aged);
  float c = cloud(vec2(at.x * 3.3, at.y * 2.4 + at.z * 1.6 - drive.x * 1.1));
  float threads = noise(vec2(at.x * 13.0 + sign(at.x) * at.y * 7.0, at.y * 3.0 + at.z * 4.0 - drive.x * 3.1));
  return fan * exp(-pow(at.y / tall, 1.3)) * smoothstep(0.24, 0.85, c) * (0.75 + 0.5 * threads) * smoothstep(-0.32, 0.35, at.z) * smoothstep(TO, 1.2, at.z) * 0.62 / (0.7 + 0.6 * aged);
}
/** It leaves the pipe under the left side, slides along the road and lifts as it cools down. */
float smoke(vec3 at) {
  float aged = clamp((-0.55 - at.x) / 1.7 + at.y * 0.30 + at.z * 0.20, 0.0, 1.4);
  vec2 p = vec2(at.x * 1.9 + u_time * 0.30, at.y * 2.2 - u_time * 0.42 + at.z * 1.3);
  vec2 wander = (vec2(cloud(p), cloud(p + 19.0)) - 0.5) * (0.20 + 0.9 * aged);
  vec2 from = (at.xy + wander - vec2(-0.80 - 0.62 * aged, 0.15 + 0.70 * aged * aged)) / vec2(0.16 + 0.46 * aged, 0.11 + 0.42 * aged);
  return exp(-dot(from, from)) * smoothstep(1.35, 0.4, aged) * smoothstep(1.5, 0.2, at.z) * 0.34;
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, stage.y * lens.w - gl_FragCoord.y) / lens.w;
  vec2 ray = vec2(pixel.x - stage.x * 0.5, pixel.y - HORIZON) / FOCAL;
  // Each point starts a little later than the one beside it: that hides the steps.
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float stretch = (TO - FROM) / float(STEPS), clear = 1.0;
  vec3 light = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    float behind = FROM + (float(i) + jitter) * stretch, z = ahead.x - behind;
    if (z < 0.5) break;
    vec3 at = vec3(ray.x * z + drive.y - drive.w * z * z - body.w, EYES - ray.y * z + drop(z), behind);
    if (at.y <= 0.0 || at.y > 1.7) continue;
    float thick = (u_force.x > 0.0 ? water(at) * u_force.x : 0.0) + (u_force.y > 0.0 ? smoke(at) * u_force.y : 0.0);
    thick *= smoothstep(0.0, 0.06, at.y) * stretch * 1.5;
    if (thick < 0.002) continue;
    // Nothing hides the tail lamps from the air behind them.
    vec2 lamp = vec2(abs(at.x) - ahead.y, at.y - ahead.z);
    float near_ = step(0.0, behind) / (0.05 + dot(lamp, lamp) + behind * behind * 0.5);
    vec3 lit = ourLamps(at.xy) * 0.55 + TAIL * strength() * near_ * 0.10 + ambience() * 1.6 + SUNLIGHT * smoothstep(0.5, 1.0, DAWN) * 1.1 * (0.3 + at.y);
    // The walk goes towards the eyes: what comes later is in front.
    light = light * (1.0 - thick) + lit * thick;
    clear *= 1.0 - thick;
  }
  if (clear > 0.997) discard;
  o_colour = seen(light / (1.0 - clear), 1.0 - clear);
}`;
