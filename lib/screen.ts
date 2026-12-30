/**
 * The height of the screen in pixels, as a world measures it with its .ancla (app/globals.css): `whole`, when the bars
 * of a phone are out of the way, and `clear`, what they leave while they are there. On a computer they are the same.
 * `innerHeight` jumps from one to the other in the middle of a scroll, so nothing that is drawn can depend on it.
 */
export function screenOf(world: Element) {
  const { offsetHeight: whole, clientHeight: clear } = world.querySelector<HTMLElement>(".ancla")!;
  return { whole, clear };
}
