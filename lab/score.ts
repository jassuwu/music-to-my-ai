/**
 * bun lab/score.ts <reply> [--seed n] [--site pace]
 *
 * The orchestra's score for a reply, to read: a column for every half second,
 * who's playing, the tune, and what's wrong with it.
 */
import { parseArgs } from "node:util";
import { AT_HAND, type Gesture, type Note, type Player, type ReplyEvent } from "../src/core/types";
import { orchestra } from "../src/directions/orchestra";
import { score } from "../src/stage/perform";
import { events, FRONT, recording } from "./streams";

const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
export const name = (m: number): string => `${NAMES[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;
const ORDER: Player[] = ["flute", "oboe", "clarinet", "bassoon", "horn", "trumpet", "trombone", "tuba", "timpani", "cymbal", "glock", "harp", "violins", "violas", "celli", "basses"];

export interface Held {
  readonly from: number;
  readonly to: number;
  readonly note: Note;
}

/** When each note really starts and stops, once desks have taken over from themselves. */
export function held(gestures: readonly Gesture[]): Held[] {
  const out: { from: number; to: number; note: Note }[] = [];
  const lines = new Map<number, { from: number; to: number; note: Note }>();
  for (const g of gestures) {
    if (g.type === "damp") {
      for (const h of out) if (h.note.stream === g.stream && h.to > g.at) h.to = g.at + g.over * 0.4;
      continue;
    }
    const line = g.hint?.["line"];
    if (line !== undefined) {
      const was = lines.get(line);
      if (g.art === "lean") continue;
      if (was && was.to > g.at) was.to = g.at;
      if (g.art === "off") {
        lines.delete(line);
        continue;
      }
    }
    if (!g.who) continue;
    const h = { from: g.at, to: g.at + g.hold, note: g };
    out.push(h);
    if (line !== undefined) lines.set(line, h);
  }
  return out;
}

/** Notes a semitone apart (or a major seventh, or a minor ninth) held together for a quarter of a second or more. */
export function clashes(notes: readonly Held[]): { at: number; a: Note; b: Note; long: number }[] {
  const out: { at: number; a: Note; b: Note; long: number }[] = [];
  const long = notes.filter((h) => h.to - h.from > 0.25 && h.note.who !== "cymbal" && ["sus", "roll"].includes(h.note.art!));
  for (let i = 0; i < long.length; i++) {
    for (let j = i + 1; j < long.length; j++) {
      const a = long[i]!, b = long[j]!;
      const both = Math.min(a.to, b.to) - Math.max(a.from, b.from);
      if (both < 0.25) continue;
      const d = Math.abs(Math.round(a.note.midi) - Math.round(b.note.midi));
      if (d === 1 || d === 13 || (d === 11 && Math.min(a.note.midi, b.note.midi) > 52)) out.push({ at: Math.max(a.from, b.from), a: a.note, b: b.note, long: both });
    }
  }
  return out;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { seed: { type: "string", default: "1" }, site: { type: "string" }, front: { type: "boolean" } } });
  const rec = await recording(positionals[0] ?? "long", values.site ? { site: values.site } : {}, values.front ? FRONT : undefined);
  const heard: ReplyEvent[] = events(rec, 0, rec.id, Number(values.seed));
  const gestures = score(orchestra, heard, Number(values.seed), () => AT_HAND, 9);
  const notes = held(gestures);
  const end = Math.max(...notes.map((h) => Math.min(h.to, h.from + 9)));
  const cols = Math.ceil(end * 2);
  const place = Array.from({ length: cols }, (_, i) => {
    const s = heard.filter((e) => e.type === "stroke" && e.at < (i + 1) / 2 && e.at >= i / 2);
    const x = s[s.length - 1];
    return x?.type === "stroke" ? (x.place === "prose" ? (s.some((e) => e.type === "stroke" && ["sentence", "question"].includes(e.stop)) ? "." : "p") : x.place[0]!) : i / 2 < rec.end.at ? " " : "|";
  });
  console.log(`${"text".padStart(10)} ${place.join("")}   ${rec.end.at.toFixed(1)} s`);
  for (const who of ORDER) {
    const row = Array.from({ length: cols }, (_, i) => {
      const on = notes.filter((h) => h.note.who === who && h.from < (i + 1) / 2 && h.to > i / 2);
      if (!on.length) return "·";
      const v = Math.max(...on.map((h) => h.note.vel));
      return on.some((h) => h.note.art === "sus" || h.note.art === "roll") ? (v > 0.66 ? "█" : v > 0.45 ? "▓" : v > 0.28 ? "▒" : "░") : v > 0.55 ? "*" : "+";
    });
    console.log(`${who.padStart(10)} ${row.join("")}`);
  }
  const tune = notes.filter((h) => h.note.role === "lead");
  console.log("\ntune", tune.map((h) => `${h.note.who!.slice(0, 2)}:${name(h.note.midi)}/${(h.to - h.from).toFixed(1)}`).join(" "));
  const bad = clashes(notes);
  console.log(`\n${notes.length} notes, ${(notes.length / rec.end.at).toFixed(1)}/s. ${bad.length} clashes, ${bad.reduce((s, c) => s + c.long, 0).toFixed(1)} s of them`);
  for (const c of bad.slice(0, 14)) console.log(`  ${c.at.toFixed(1)}s ${c.a.who} ${name(c.a.midi)} with ${c.b.who} ${name(c.b.midi)} for ${c.long.toFixed(1)}`);
}
