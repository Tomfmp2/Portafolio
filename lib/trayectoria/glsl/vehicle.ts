import { LIGHT, PLACE, SCENE } from "./scene";

/** Something flat that looks at us, as far as the car: metres from the road under it, left, bottom, right and top. */
export const VEHICLE_AT = `${SCENE}
uniform vec4 u_frame;
out vec2 v_uv;
out vec2 v_spot;
${PLACE}
void main() {
  vec2 corner = vec2(gl_VertexID % 2, gl_VertexID / 2);
  v_spot = mix(u_frame.xy, u_frame.zw, corner);
  v_uv = vec2(corner.x, 1.0 - corner.y);
  // It leans out on the bends, and the road shakes it a little.
  float shake = (sin(drive.x * 1.7) * 0.4 + sin(drive.x * 0.61)) * 0.004 * smoothstep(2.0, 6.0, ahead.x);
  gl_Position = place(vec3(v_spot.x - drive.w * 7.0 * v_spot.y, v_spot.y + shake * step(0.2, v_spot.y), ahead.x));
}`;

/** The light that reaches the back of the car: from the sky, from our lamps and from its own. */
const LIT = `
vec3 ambience() { return mix(vec3(0.0085, 0.0112, 0.0200), vec3(0.150, 0.145, 0.200), smoothstep(0.0, 0.7, DAWN)); }
/** The low beams stop at the height of our own lamps, but for our side, where they climb: past that line there is only what the road sends back. */
vec3 ourLamps(vec2 spot) {
  float low = mix(0.26, 1.0, smoothstep(0.20, -0.16, spot.y - 0.86 - max(spot.x + 0.15, 0.0) * 0.27));
  // Whiter than on the road, or the paint would turn orange.
  return mix(HEADLIGHT, vec3(1.0, 0.97, 0.90), 0.75) * (1.15 * low + HIGH * 1.6) / (1.0 + ahead.x * ahead.x / 70.0);
}
/** On film a lamp is only as bright as the paper; the wet road gets to see how strong it really is. */
float strength() { return (1.0 + light.z * 2.2) * (IN_WATER ? 9.0 : 1.0); }
`;

/** The car ahead: one photograph for each light that reaches it, and all of them added up. */
export const VEHICLE = `${SCENE}
/** Under the sky; before our lamps; and one light in each channel: the sun ahead, the tail lamps and the reversing ones. */
uniform sampler2D u_car, u_carLamps, u_carOwn;
/** How much of the frame fades out at its edges. */
uniform float u_soft;
in vec2 v_uv;
in vec2 v_spot;
out vec4 o_colour;
${LIGHT}${LIT}
void main() {
  vec4 body = texture(u_car, v_uv);
  if (body.a < 0.004) { o_colour = vec4(0.0); return; }
  vec3 open = body.rgb / body.a, ours = texture(u_carLamps, v_uv).rgb / body.a, own = texture(u_carOwn, v_uv).rgb / body.a;
  open *= open; ours *= ours; own *= own;
  vec3 colour = 1.2 * (open * ambience() + ours * ourLamps(v_spot)) + own.r * SUNLIGHT * smoothstep(0.55, 1.0, DAWN) * 9.0;
  colour += own.g * TAIL * strength() + own.b * vec3(1.0, 0.90, 0.74) * light.w * 1.6;
  vec2 edge = min(v_uv, 1.0 - v_uv);
  o_colour = seen(colour, body.a * smoothstep(0.0, u_soft + 0.0001, min(edge.x, edge.y)) * over(v_spot.y, ahead.x));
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
uniform vec3 u_shine;
uniform vec2 u_centre;
out vec4 o_colour;
${LIGHT}
void main() {
  vec2 away = (v_spot - u_centre) / ahead.x;
  float r = length(away);
  float halo = (0.017 * exp(-r * 13.0) + 0.012 * exp(-abs(away.y) * 110.0 - abs(away.x) * 8.0)) * (1.0 - 0.8 * DAWN) + 0.30 * exp(-r * 70.0) * (1.0 - 0.5 * DAWN);
  o_colour = shining(u_shine * halo * smoothstep(0.42, 0.20, r) * over(u_centre.y, ahead.x));
}`;
