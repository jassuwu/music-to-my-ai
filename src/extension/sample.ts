import type { Place, ReplyEvent } from "../core/types";
import { Reader } from "../read/reader";

/**
 * Something to hear a sound by before there's been a reply. It's read the way a
 * real one is, so it can't sound better than the real thing.
 */
const SAID: readonly (readonly [Place, string])[] = [
  ["prose", "me, | talking. | every | word or | so plays | a note, | and nobody | wrote | the tune."],
  ["list", "a coat, "],
  ["list", "the good | headphones, "],
  ["list", "less than | that."],
  ["prose", "and when | i'm done, | you can | tell."],
];

export function sample(): ReplyEvent[] {
  const reader = new Reader("sample", "", 0);
  const events: ReplyEvent[] = [reader.begin(0)];
  let at = 0;
  SAID.forEach(([place, line], block) => {
    const ordinal = place === "list" ? block : 0;
    for (const text of line.split("| ")) {
      const s = reader.read({ at, text, place, block, level: ordinal ? 1 : 0, ordinal });
      if (s) events.push(s);
      // Uneven, the way they come.
      at += 0.2 + 0.018 * text.length + (/[.,] ?$/.test(text) ? 0.12 : 0);
    }
  });
  events.push(reader.end(at + 0.3, "done"));
  return events;
}
