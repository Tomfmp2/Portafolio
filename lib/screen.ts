/**
 * The height of the screen in pixels, as a world measures it with its .ancla (app/globals.css): `whole`, without the bars
 * of a phone; `clear`, what they are leaving now, and `least`, what they leave when they are there. On a computer they are all the same.
 */
export function screenOf(world: Element) {
  const { offsetHeight: whole, clientHeight: clear, clientLeft: bars } = world.querySelector<HTMLElement>(".ancla")!;
  return { whole, clear, least: whole - bars };
}

/** Part of the height of a stage that is in sight whether the bars are there or not. */
export function seenIn(world: Element) {
  const { whole, least } = screenOf(world);
  return least / whole;
}

/** What makes room for the bars gets there at once: in the middle of the way it cannot be measured. */
export function settle(...parts: (Element | null | undefined)[]) {
  for (const part of parts) part?.getAnimations().forEach((change) => change.finish());
}
