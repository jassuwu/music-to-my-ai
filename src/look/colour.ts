/** Harmony as colour, the same everywhere: neighbours on the circle of fifths are neighbours in hue. */
export type Rgb = readonly [number, number, number];

/** OKLCH to linear-light sRGB, 0-1. Linear, because lights add. */
export function light(l: number, c: number, hue: number): Rgb {
  const h = (hue * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    Math.max(0, 4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    Math.max(0, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    Math.max(0, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
  ];
}

/** Linear light to what a canvas wants, 0-255. Rolls off instead of clipping. */
export const shown = (x: number): number => Math.round(255 * Math.min(1, (1 - Math.exp(-x * 1.6)) ** (1 / 2.2)));

/** Where a pitch sits on the wheel. A fifth is 30 degrees, a semitone is most of the way round. */
export function hueOf(midi: number): number {
  const pc = (((midi % 12) + 12) % 12) * 7;
  return (pc % 12) * 30 + 40;
}

/** The colour of a note: hue from its pitch, paler as it climbs. */
export const noteLight = (midi: number): Rgb => light(0.52 + 0.3 * Math.min(1, Math.max(0, (midi - 34) / 56)), 0.17, hueOf(midi));
