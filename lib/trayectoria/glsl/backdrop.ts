import { CHANCE } from "@/lib/gl";
import { ROAD } from "./ground";
import { LIGHT, SCENE } from "./scene";

/** What the picture of the mountains covers, in tangents: to each side, over the horizon and under it. */
export const VIEW = { side: 1.55, over: 0.27, under: 0.13 };

/** The sky, and the mountains of Santander from the road that comes down from the airport. */
export const BACKDROP = `${SCENE}
uniform sampler2D u_mountains, u_clouds;
in vec2 v_at;
out vec4 o_colour;
${LIGHT}
/**
 * The surface of the sun, for eyes that get used to it: first white, then cells that boil. It ends
 * up with the colours of the sand of the last world (lib/contacto/glsl.ts), because it turns into it.
 */
vec3 skin(vec2 at) {
  float edge = min(dot(at, at), 1.0), time = drive.x * 0.09;
  // The closer, the more they lie down, like dunes.
  vec2 q = at * vec2(mix(13.0, 7.0, USED), 15.0);
  vec2 bent = (vec2(noise(q * 0.8 + time), noise(q * 0.8 + vec2(9.0, 4.0) - time)) - 0.5) * 3.0;
  float cells = noise(q * 1.7 + bent + time * 0.6) * 0.48 + noise(q * 3.9 + bent * 1.6 - time) * 0.31 + noise(q * 9.0 + bent * 2.0) * 0.21;
  float hot = smoothstep(0.24, 0.80, cells);
  vec3 blinding = film(vec3(11.0, 5.4, 1.35) * exp(-3.1 * USED) * mix(1.0, 0.35 + 1.5 * hot, USED));
  vec3 colour = mix(vec3(0.62, 0.030, 0.003), vec3(1.0, 0.102, 0.0137), smoothstep(0.24, 0.46, cells));
  colour = mix(colour, vec3(1.0, 0.33, 0.085), smoothstep(0.52, 0.80, cells) * 0.85);
  // It curves away, and there it is colder.
  colour *= mix(1.0, 0.55, edge * edge * edge);
  return mix(blinding, pow(colour, vec3(1.0 / 2.2)), smoothstep(0.35, 0.95, USED));
}

void main() {
  float flip = IN_WATER ? -1.0 : 1.0;
  float raised = (HORIZON - v_at.y) / far.x * flip;
  vec2 at = vec2((v_at.x - stage.x * 0.5) / far.x + far.y, raised - SLOPE);
  float up = max(at.y, 0.0), side = at.x * at.x;
  float blue = smoothstep(0.0, 0.45, DAWN), gold = smoothstep(0.25, 1.0, DAWN);

  vec3 air = mix(vec3(0.0230, 0.0340, 0.0700), vec3(0.0080, 0.0130, 0.0330), smoothstep(0.0, 0.5, up));
  air += vec3(0.0950, 0.0500, 0.0210) * exp(-up * 7.5 - (at.x + 0.2) * (at.x + 0.2) * 1.5) * (1.0 - blue * 0.6);
  air = mix(air, mix(vec3(0.050, 0.066, 0.118), vec3(0.018, 0.030, 0.076), smoothstep(0.0, 0.5, up)), blue);
  air += vec3(0.42, 0.135, 0.125) * exp(-up * 3.4 - side * 0.45) * gold * 0.55;
  air += vec3(1.15, 0.36, 0.070) * exp(-up * mix(15.0, 6.2, gold) - side * mix(3.0, 1.1, gold)) * gold * gold * 1.35;

  // The clouds take the light of whatever is under them: the town, and later the sun.
  vec4 cloud = texture(u_clouds, vec2(at.x / ${(VIEW.side * 2).toFixed(2)} + 0.5, 1.0 - up / 0.62));
  float cover = cloud.g * smoothstep(0.0, 0.05, up);
  vec3 lit = vec3(0.0420, 0.0350, 0.0450) * (0.35 + cloud.b * 0.6) + vec3(0.150, 0.072, 0.028) * exp(-up * 5.5 - (at.x + 0.2) * (at.x + 0.2) * 1.2) * (0.5 + cloud.g) * (1.0 - blue) + vec3(0.075, 0.075, 0.115) * blue * (0.45 + cloud.b * 0.75)
    + vec3(1.35, 0.42, 0.13) * cloud.r * gold * gold * exp(-side * 0.75 - up * 1.6) * 1.1;
  air = mix(air, lit, cover * 0.88);

  // A few stars, where the lamps of the town let them be seen.
  vec2 grid = at * 210.0;
  vec4 dice = texelFetch(u_chance, ivec2(floor(grid)) & ${CHANCE - 1}, 0);
  vec2 away = (fract(grid) - 0.2 - dice.xy * 0.6) / 210.0 * far.x * lens.w;
  air += step(0.986, dice.z) * dice.w * dice.w * dice.w * exp(-dot(away, away) * 0.9) * smoothstep(0.08, 0.45, up) * (1.0 - blue) * (1.0 - cover) * 0.6;

  // The sun, once it is over the mountains. Its glow grows with it.
  vec2 sun = vec2(at.x - far.y, raised) * far.x / stage.y - vec2(0.0, far.z);
  float distance_ = length(sun), wide = distance_ / far.w * 0.065;
  float risen = smoothstep(0.55, 0.92, DAWN);
  air *= 1.0 - 0.80 * USED;
  air += vec3(1.0, 0.36, 0.075) * (exp(-wide * 6.5) * 1.5 + exp(-wide * 22.0) * 2.0) * risen * (1.0 - 0.62 * USED);
  float soft = 0.8 / (stage.y * lens.w);
  float disc = smoothstep(far.w + soft, far.w - soft, distance_);
  air = mix(air, vec3(11.0, 5.4, 1.35) * (IN_WATER ? 0.35 * exp(-2.2 * USED) : exp(-3.1 * USED)), disc);

  vec4 land = texture(u_mountains, vec2(at.x / ${(VIEW.side * 2).toFixed(2)} + 0.5, (${VIEW.over} - at.y) / ${(VIEW.over + VIEW.under).toFixed(2)}));
  land.a *= step(at.y, ${VIEW.over - 0.002});
  land.rgb /= max(land.a, 0.01);
  land.rg *= land.rg;
  vec3 ground = land.r * mix(vec3(0.0300, 0.0430, 0.0800), vec3(0.030, 0.034, 0.055), blue) + land.g * mix(vec3(0.0070, 0.0110, 0.0230), vec3(0.050, 0.056, 0.084), blue);
  // In the morning the mist lies in the valleys.
  float mist = clamp(land.b + smoothstep(0.02, -0.07, at.y) * 0.30 * blue + smoothstep(${(-VIEW.under * 0.6).toFixed(3)}, ${(-VIEW.under * 0.97).toFixed(3)}, at.y), 0.0, 1.0);
  ground = mix(ground, haze(at.x - 0.05) * (1.0 + risen * exp(-side * 3.0) * 0.5), mist);
  ground *= 1.0 - 0.75 * USED;
  o_colour = seen(mix(air, ground, land.a), 1.0);
  if (!IN_WATER && USED > 0.0 && disc > 0.0 && land.a < 1.0) o_colour.rgb = mix(o_colour.rgb, skin(sun / far.w), smoothstep(0.0, 0.08, USED) * disc * (1.0 - land.a));
}`;

/** The lamps of Bucaramanga and the towns around it, each one where it is. */
export const TOWN = `${SCENE}
/** Tangents from the middle of the picture, brightness and chance. */
layout(location = 0) in vec4 a_lamp;
out vec3 v_colour;
const float EDGE = ${ROAD.edge.toFixed(2)};
void main() {
  vec2 at = vec2(a_lamp.x - far.y, a_lamp.y + SLOPE) * far.x;
  vec2 pixel = vec2(stage.x * 0.5 + at.x, HORIZON - (IN_WATER ? -at.y : at.y));
  // Under the horizon the road covers them, but for what is past its edge.
  float down = -at.y / FOCAL, z = reach(max(down, browLine()));
  bool hidden = down > browLine() && at.x / FOCAL * z + drive.y - drive.w * z * z > EDGE;
  float size = clamp(0.55 + a_lamp.z * 0.50, 0.6, 1.7) * lens.w * max(1.0, stage.y / 900.0);
  float flicker = 0.75 + 0.25 * sin(a_lamp.w * 90.0 + drive.x * (0.5 + a_lamp.w));
  v_colour = mix(vec3(1.0, 0.44, 0.12), vec3(0.95, 0.88, 0.74), step(0.62, fract(a_lamp.w * 7.0)))
    * a_lamp.z * flicker * (IN_WATER ? 9.0 : 1.15) * (1.0 - smoothstep(0.30, 0.85, DAWN));
  gl_Position = hidden ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(pixel.x / stage.x * 2.0 - 1.0, 1.0 - (pixel.y - stage.z) / stage.w * 2.0, 0.0, 1.0);
  gl_PointSize = size * 4.0;
}`;

export const LAMP = `${SCENE}
in vec3 v_colour;
out vec4 o_colour;
${LIGHT}
void main() {
  float away = length(gl_PointCoord - 0.5) * 4.0;
  o_colour = shining(v_colour * (exp(-away * away * 1.6) + 0.05 * exp(-away * 1.3)) * smoothstep(2.0, 1.4, away));
}`;
