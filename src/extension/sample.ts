import type { Place, ReplyEvent } from "../core/types";
import { Reader } from "../read/reader";

/**
 * About four seconds to hear a voice by, for when it's picked. It's read the way
 * a real reply is, so it can't sound better than the real thing.
 */
const SAID: readonly (readonly [Place, string])[] = [
  ["heading", "this | one."],
  ["prose", "every few | words that | land, | play | a note, | and a longer piece | plays a bigger one."],
  ["list", "like | this, "],
  ["list", "or this."],
];

export function sample(): ReplyEvent[] {
  const reader = new Reader("sample", "", 0);
  const events: ReplyEvent[] = [reader.begin(0)];
  let at = 0;
  let items = 0;
  SAID.forEach(([place, line], block) => {
    const ordinal = place === "list" ? ++items : 0;
    for (const text of line.split("| ")) {
      const s = reader.read({ at, text, place, block, level: place === "prose" ? 0 : 1, ordinal });
      if (s) events.push(s);
      // Uneven, the way they come.
      at += 0.17 + 0.012 * text.length + (/[.,] ?$/.test(text) ? 0.1 : 0);
    }
  });
  events.push(reader.end(at + 0.1, "done"));
  return events;
}
