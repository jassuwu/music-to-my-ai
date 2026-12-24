/**
 * bun lab/fingers/tab.ts <reply> [--seed n] [--site pace] [--near 0..1]
 *
 * What the composer wrote, as tablature that runs down the page: one line per
 * stroke of the hand, low string on the left. For reading, not for shipping.
 *
 *   h hammered  p pulled off  s slid  o harmonic  m palm on the bridge
 */
import { parseArgs } from "node:util";
import { AT_HAND, type Composer, type Gesture, type Note, type ReplyEvent, type Scene } from "../../src/core/types";
import { compose } from "../../src/stage/perform";
import { events, recording } from "../streams";
import { Fingers, HOW } from "../../src/directions/fingers/composer";
import type { Song } from "../../src/directions/fingers/song";

const NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
export const name = (midi: number): string => `${NAMES[((Math.round(midi) % 12) + 12) % 12]}${Math.floor(Math.round(midi) / 12) - 1}`;

export interface Line {
  readonly at: number;
  readonly notes: Note[];
  chord: string;
}

/** Notes in one stroke of the hand: each within 60 ms of the one before. */
export function lines(gestures: readonly Gesture[]): Line[] {
  const out: Line[] = [];
  let end = -9;
  for (const g of gestures) {
    if (g.type !== "note") continue;
    if (g.at - end > 0.06) out.push({ at: g.at, notes: [], chord: "" });
    out[out.length - 1]!.notes.push(g);
    end = g.at;
  }
  return out;
}

/** Listens in on the composer, to know which chord each note was written under. */
export class Overhear implements Composer {
  readonly chords = new Map<Gesture, string>();
  constructor(readonly inner: Fingers) {}
  private get song(): Song | null {
    return (this.inner as unknown as { song: Song | null }).song;
  }
  get about(): string {
    const s = this.song;
    return s ? `${s.book.id} tuning, capo ${s.capo}, figure ${s.figure}, ideas ${s.ideas.map((t) => t.map((h) => h.join(" ")).join(" | ")).join("  //  ")}` : "";
  }
  private note(list: Gesture[]): Gesture[] {
    for (const g of list) this.chords.set(g, this.song?.chord ?? "");
    return list;
  }
  hear(e: ReplyEvent, s: Scene): Gesture[] {
    return this.note(this.inner.hear(e, s));
  }
  tick(now: number): Gesture[] {
    return this.note(this.inner.tick(now));
  }
}

const RANKED = new Set(["clause", "sentence", "question", "line"]);
const MARK: Record<number, string> = { [HOW.hammer]: "h", [HOW.pull]: "p", [HOW.slide]: "s", [HOW.bell]: "o", [HOW.palm]: "m", [HOW.hush]: "#", [HOW.touch]: "~" };

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { seed: { type: "string", default: "1" }, site: { type: "string" }, near: { type: "string", default: "1" } },
  });
  const heard = events(await recording(positionals[0] ?? "question", values.site ? { site: values.site } : {}), 0.5);
  const ear = new Overhear(new Fingers(Number(values.seed)));
  const near = Number(values.near);
  const gestures = compose(ear, heard, () => ({ ...AT_HAND, near }), 10);
  const all = lines(gestures);
  const causes = new Map(heard.map((e) => [e.at, e]));
  console.log(ear.about);
  let chord = "";
  let last = 0;
  for (const l of all) {
    const cells = Array.from({ length: 6 }, () => " . ");
    for (const n of l.notes) {
      const h = n.hint!;
      const was = cells[h.string!]!.trim();
      const skin = h.how === HOW.touch || h.how === HOW.hush;
      const it = `${skin ? "" : h.fret! - (ear.inner as unknown as { song: Song }).song.capo}${MARK[h.how!] ?? ""}`;
      cells[h.string!] = (was === "." ? it : `${was}${it}`).padStart(2).padEnd(3);
    }
    const c = ear.chords.get(l.notes[0]!)!;
    const lead = l.notes.filter((n) => n.role === "lead").map((n) => name(n.midi)).join(">");
    const e = causes.get(l.notes[0]!.cause);
    const what = e?.type === "stroke" ? `${e.place === "prose" ? "" : e.place}${e.opens ? " OPEN" : ""}${RANKED.has(e.stop) ? ` ${e.stop}` : ""}${e.asking ? " ?" : ""}` : (e?.type ?? "held");
    console.log(
      `${l.at.toFixed(2).padStart(6)} ${`+${(l.at - last).toFixed(2)}`} ${(c === chord ? "" : c).padEnd(5)}${cells.join("")} ${lead.padEnd(8)} v${l.notes.map((n) => Math.round(n.vel * 100)).join(",").padEnd(18)} ${what}`,
    );
    chord = c;
    last = l.at;
  }
}
