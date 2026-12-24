/**
 * bun lab/breath/arrivals.ts <render.wav> …      (needs the .json beside it)
 *
 * Can you hear each piece of text land? For every note: how long its own pitch
 * takes to come up, how much the whole sound moves when it does, and how long
 * after the text that was. Then what's left once the text stops.
 */
import type { Gesture, Note, ReplyEvent } from "../../src/core/types";
import { readWav } from "../ears";
import { follow } from "./measure";

const pct = (x: number[], p: number): number => [...x].sort((a, b) => a - b)[Math.min(x.length - 1, Math.floor(x.length * p))] ?? NaN;
const dB = (v: number): number => 20 * Math.log10(v + 1e-9);

for (const file of process.argv.slice(2)) {
  const { l, r, rate } = readWav(await Bun.file(file).arrayBuffer());
  const { events, gestures } = (await Bun.file(file.replace(/\.wav$/, ".json")).json()) as { events: ReplyEvent[]; gestures: Gesture[] };
  const x = l.map((v, i) => (v + r[i]!) / 2);
  const notes = gestures.filter((g): g is Note => g.type === "note");
  const speak: number[] = [];
  const lift: number[] = [];
  const own: number[] = [];
  const heard: number[] = [];
  const level = (t: number, w = 0.02): number => {
    let s = 0;
    const a = Math.max(0, Math.floor((t - w / 2) * rate));
    for (let i = a; i < a + w * rate; i++) s += l[i]! ** 2 + r[i]! ** 2;
    return 10 * Math.log10(s / (w * rate * 2) + 1e-12);
  };
  for (const n of notes) {
    const f = 440 * 2 ** ((n.midi - 69) / 12);
    const at = Math.floor(n.at * rate);
    const a = follow(x, at - Math.floor(0.06 * rate), at + Math.floor(0.22 * rate), f, rate, Math.max(0.01, 1.6 / f)).a;
    const from = Math.min(...a.slice(8, 13));
    const top = Math.max(...a.slice(12, 40));
    own.push(dB(top) - dB(from));
    const half = a.findIndex((v, i) => i >= 12 && v > from + (top - from) * 0.5);
    if (dB(top) - dB(from) > 3) speak.push((half - 12) * 5);
    if (dB(top) - dB(from) > 3) heard.push((n.at - n.cause) * 1000 + (half - 12) * 5);
    lift.push(Math.max(level(n.at + 0.05), level(n.at + 0.08)) - level(n.at - 0.015));
  }
  const last = events.filter((e) => e.type === "stroke").pop()!.at;
  console.log(
    `${file.split("/").pop()}: ${notes.length} notes\n` +
      `  its own pitch rises, dB      p10 ${pct(own, 0.1).toFixed(1)}  median ${pct(own, 0.5).toFixed(1)}   under 2 dB: ${own.filter((v) => v < 2).length}\n` +
      `  half way up after, ms        median ${pct(speak, 0.5)}  p90 ${pct(speak, 0.9)}\n` +
      `  half way up after its text   median ${pct(heard, 0.5).toFixed(0)}  p95 ${pct(heard, 0.95).toFixed(0)}\n` +
      `  the whole sound moves, dB    p10 ${pct(lift, 0.1).toFixed(1)}  median ${pct(lift, 0.5).toFixed(1)}  p90 ${pct(lift, 0.9).toFixed(1)}\n` +
      `  after the last text, dB      ${[-0.3, 0.5, 1, 2, 3, 4, 6].map((t) => `${t}s ${level(last + t, 0.2).toFixed(0)}`).join("  ")}`,
  );
}
