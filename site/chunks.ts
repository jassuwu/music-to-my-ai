import type { Rng } from "../src/music/rng";

/** Milliseconds between pieces, give or take a quarter. claude.ai's, measured. */
const GAP = 208;

/** Past this a pasted text is cut. At this pace it's about two minutes. */
export const MOST = 4000;

/**
 * A reply cut the way it comes off a model: a word or two at a time, with the
 * space in front, and now and then half of a long one. About six characters.
 */
export function chunks(text: string, r: Rng): string[] {
  // A long run with no space in it is a script that doesn't use them, or a url.
  const words = (text.match(/\s*\S+|\s+$/g) ?? []).flatMap((word) => {
    const all = Array.from(word);
    if (all.length < 8 || (all.length <= 16 && r() > 0.2)) return [word];
    const bits: string[] = [];
    while (all.length > 0) bits.push(all.splice(0, 4 + Math.floor(r() * 5)).join(""));
    return bits;
  });
  const out: string[] = [];
  while (words.length > 0) out.push(words.splice(0, r() < 0.8 ? 1 : 2).join(""));
  return out;
}

export const gap = (r: Rng): number => GAP * (0.75 + 0.5 * r());

/** The most of a long text that ends on a whole word. */
export function clip(text: string): string {
  if (text.length <= MOST) return text;
  const cut = text.slice(0, MOST);
  const word = cut.search(/\s\S*$/);
  return `${(word > MOST - 200 ? cut.slice(0, word) : cut).trimEnd()}…`;
}
