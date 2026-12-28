import { CUT, ROAD } from "./ground";
import { LIGHT, PLACE, SCENE } from "./scene";

/** Side of the picture where every plant is, in pixels. */
export const ATLAS = 1024;

/** One picture of a plant for each one that stands by the road, always facing us. */
export const PLANT_AT = `${SCENE}
/** Metres to the side, height of its foot, metres from the start of the road, and chance. */
layout(location = 0) in vec4 a_where;
/** Half its width, negative if it is seen in a mirror, its height, and how much of our light it takes. */
layout(location = 1) in vec3 a_size;
/** Its place in the picture, in pixels: left, top, width and height. */
layout(location = 2) in vec4 a_piece;
out vec2 v_uv;
out vec3 v_spot;
out vec3 v_dice;
/** Pixels of the picture from its left side and from its top, and how wide it is. */
out vec2 v_edge;
flat out float v_side;
/** Metres of it over the bank that the curve puts before it. */
out float v_clear;
${PLACE}${CUT}
/** How high something has to be there, to be seen over the bank on this side of it: nothing else would hide it, as it is painted later. */
float sill(vec3 at) {
  float eyes = IN_WATER ? -EYES : EYES, across = at.x - drive.y + drive.w * at.z * at.z, tall = -1000.0;
  for (int i = 1; i < 12; i++) {
    float part = float(i) / 12.0, z = at.z * part;
    float away = across * part + drive.y - drive.w * z * z - ${ROAD.bank.toFixed(2)};
    tall = max(tall, (cut(clamp(away / 2.1, 0.0, 1.0), clamp((away - 2.1) / 7.0, 0.0, 1.0)) - drop(z) - eyes) / part);
  }
  return tall + eyes + drop(at.z);
}
void main() {
  vec2 corner = vec2(gl_VertexID % 2, gl_VertexID / 2);
  float z = a_where.z - drive.x;
  v_spot = vec3(a_where.x + (corner.x * 2.0 - 1.0) * abs(a_size.x), a_where.y + corner.y * a_size.y, z);
  float across = a_size.x < 0.0 ? 1.0 - corner.x : corner.x;
  v_uv = (a_piece.xy + vec2(across, 1.0 - corner.y) * a_piece.zw) / ${ATLAS}.0;
  v_edge = vec2(corner.x, 1.0 - corner.y) * a_piece.zw;
  v_side = a_piece.z;
  // On the side of the valley there is no bank.
  v_clear = a_where.x > 0.0 ? v_spot.y - sill(v_spot) : 1.0;
  // Grass comes out of the ground; what has a trunk stands on it.
  v_dice = vec3(a_where.w, a_size.z, a_size.y < abs(a_size.x) ? corner.y * 5.0 : 1.0);
  bool hidden = z > brow() && a_where.y + a_size.y - drop(z) < EYES - browLine() * z;
  gl_Position = z < 0.9 || z > ${ROAD.end.toFixed(1)} || hidden ? vec4(2.0, 2.0, 2.0, 1.0) : place(v_spot);
}`;

export const PLANT = `${SCENE}
uniform sampler2D u_plants;
in vec2 v_uv;
in vec3 v_spot;
in vec3 v_dice;
in vec2 v_edge;
flat in float v_side;
in float v_clear;
out vec4 o_colour;
${LIGHT}
void main() {
  vec4 leaf = texture(u_plants, v_uv, -0.6);
  // Next to its sides, a reduced picture has something of the plant that is beside it.
  vec2 inside = vec2(min(v_edge.x, v_side - v_edge.x), v_edge.y) / max(fwidth(v_edge), vec2(0.5));
  // Reducing a picture thins its leaves out: what is far keeps its body.
  float cover = smoothstep(0.06, 0.62, leaf.a) * smoothstep(0.4, 1.8, min(inside.x, inside.y)) * smoothstep(0.9, 2.2, v_spot.z) * smoothstep(0.05, 1.0, v_dice.z) * smoothstep(-0.10, 0.25, v_clear) * (v_spot.x > ${ROAD.edge.toFixed(2)} ? over(v_spot.y, v_spot.z) : 1.0);
  if (cover < 0.01) { o_colour = vec4(0.0); return; }
  float front = leaf.r * leaf.r, through = leaf.g * leaf.g, wood = leaf.b;
  vec3 green = mix(vec3(0.72, 0.98, 0.26), vec3(1.10, 0.92, 0.34), v_dice.x * v_dice.x);
  vec3 body = mix(green, vec3(1.05, 0.86, 0.66), wood) * front * (0.65 + fract(v_dice.x * 13.0) * 0.8);
  vec3 sky = mix(vec3(0.0135, 0.0185, 0.0340), vec3(0.090, 0.094, 0.135), smoothstep(0.0, 0.6, DAWN)) + vec3(0.16, 0.070, 0.035) * smoothstep(0.4, 1.0, DAWN);
  float across = (v_spot.x - drive.y) / v_spot.z + far.y;
  vec3 colour = body * (lamps(v_spot) * HEADLIGHT * 3.2 * v_dice.y + sky * 1.5);
  // With the sun behind, each leaf lets some of it through.
  colour += through * mix(vec3(1.0, 0.92, 0.22), vec3(1.0), wood * 0.6) * SUNLIGHT * smoothstep(0.5, 1.0, DAWN) * (0.35 + 1.5 * exp(-across * across * 2.2)) * 1.5;
  colour = mix(colour, haze(across), 1.0 - exp(-v_spot.z * v_spot.z / mix(16000.0, 5200.0, DAWN)));
  o_colour = seen(colour, cover);
}`;
