export const clamp = (x: number) => Math.min(1, Math.max(0, x));
export const ease = (x: number) => x * x * (3 - 2 * x);
export const span = (x: number, { from, to }: { from: number; to: number }) => clamp((x - from) / (to - from));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
