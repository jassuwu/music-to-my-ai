import { PACES, stream, type Piece, type Recording } from "../lab/replay";
import type { Arrival } from "../src/core/types";
import { looksLikeCode } from "./words";

/**
 * Something you typed, as a link that plays it in your own time. It all goes
 * after the #, which browsers keep to themselves: opening one tells nobody what
 * it says.
 *
 * version, then for each piece: how long since the last one (hundredths of a
 * second), how many bytes, the bytes.
 */
export const MOST = 1500;
const START = "#say=";
const VERSION = 1;
/** Nobody wants to sit through someone else thinking about it. */
const LONGEST = 1.5;

/** Whole words, up to the most it'll take. */
export function trim(text: string, most = MOST): string {
  const t = text.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (t.length <= most) return t;
  const cut = t.slice(0, most);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("\n"), most * 0.8)).replace(/[\ud800-\udbff]$/, "").trimEnd();
}

/** A block of text nobody typed, arriving the way a reply does. */
export function pasted(text: string): Recording {
  const said = looksLikeCode(text) ? "```\n" + trim(text, MOST - 8) + "\n```" : trim(text);
  const { pieces, last } = stream(said, text.length < 240 ? PACES.slow! : PACES.claude!, text.length + 1);
  // It says so when it left some out.
  const title = trim(text).length < trim(text, Infinity).length ? "the first 1,500 letters of it." : "";
  return { id: "pasted", title, site: "you", pieces, end: { at: last + 0.4, how: "done" } };
}

export function link(pieces: readonly (Piece | Arrival)[]): string {
  const bytes = [VERSION];
  const number = (n: number): void => {
    for (; n > 127; n >>= 7) bytes.push((n & 127) | 128);
    bytes.push(n);
  };
  let before = pieces[0]?.at ?? 0;
  for (const p of pieces) {
    const text = new TextEncoder().encode(p.text);
    number(Math.round(Math.min(LONGEST, Math.max(0, p.at - before)) * 100));
    number(text.length);
    bytes.push(...text);
    before = p.at;
  }
  return START + btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Null if it isn't one, or somebody's been at it. */
export function opened(hash: string): Recording | null {
  if (!hash.startsWith(START) || hash.length > MOST * 8) return null;
  try {
    const bytes = Uint8Array.from(atob(hash.slice(START.length).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    if (bytes[0] !== VERSION) return null;
    let i = 1;
    const number = (): number => {
      let n = 0;
      for (let shift = 0; shift < 28; shift += 7) {
        const b = bytes[i++];
        if (b === undefined) throw new Error("short");
        n |= (b & 127) << shift;
        if (b < 128) return n;
      }
      throw new Error("long");
    };
    const pieces: Piece[] = [];
    let at = 0;
    let long = 0;
    while (i < bytes.length) {
      at += Math.min(LONGEST, number() / 100);
      const size = number();
      if (i + size > bytes.length) return null;
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(i, i + size));
      i += size;
      long += text.length;
      if (long > MOST) return null;
      pieces.push({ at, text });
    }
    if (pieces.length === 0 || pieces.every((p) => p.text.trim() === "")) return null;
    return { id: "sent", title: "", site: "you", pieces, end: { at: at + 0.4, how: "done" } };
  } catch {
    return null;
  }
}
