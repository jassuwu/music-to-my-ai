/**
 * bun lab/postcards/read.ts [seeds]
 *
 * The score, counted. Does the low hand really follow the gaps? Does the tune
 * come back to itself, and not too often? Does anything grind?
 */
import { AT_HAND, type Note } from "../../src/core/types";
import { Postcards } from "../../src/directions/postcards/composer";
import { compose } from "../../src/stage/perform";
import { events, recording } from "../streams";

const seeds = Number(process.argv[2] ?? 6);
const mean = (x: number[]): number => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length);
const REPLIES = ["essay", "email", "why", "research", "long", "refactor", "plan"];
for (const site of ["claude", "chatgpt", "frames"]) {
  const low: number[] = [], high: number[] = [], rate: number[] = [], lateRate: number[] = [], moves: number[] = [];
  const groups = new Map<number, number>();
  let back3 = 0, pairs = 0, leads = 0, onsets = 0, back = 0, triples = 0, grind = 0, checked = 0, steps = 0, leaps = 0, same = 0, jumps = 0, vlow = 0, vhigh = 0, land = 0;
  const who = [0, 0, 0];
  const range: [number, number][] = [[999, 0], [999, 0], [999, 0]];
  for (const id of REPLIES) for (let seed = 1; seed <= seeds; seed++) {
    const heard = events(await recording(id, { site, seed }), 0, id, seed * 7);
    const c = new Postcards(seed);
    c.trace = (_, what) => { if (/^(lands|closes)/.test(what)) land++; };
    const notes = compose(c, heard, () => AT_HAND, 9).filter((g): g is Note => g.type === "note");
    const place = new Map(heard.map((e) => [e.at, e.type === "stroke" ? e.place : "end"]));
    const by: Note[][] = [];
    for (const n of notes) (by.length && by[by.length - 1]![0]!.cause === n.cause ? by[by.length - 1]! : (by.push([]), by[by.length - 1]!)).push(n);
    const end = by[by.length - 1]![0]!.at;
    rate.push(by.filter((b) => b[0]!.at < 10).length / Math.min(10, end));
    if (end > 40) lateRate.push(by.filter((b) => b[0]!.at > end - 15).length / 15);
    let run = 0;
    for (let i = 1; i < by.length; i++) {
      const b = by[i]!, a = by[i - 1]!;
      if (place.get(b[0]!.cause) !== "prose" || place.get(a[0]!.cause) !== "prose") { run = 0; continue; }
      onsets++;
      const wait = b[0]!.at - a[0]!.at;
      const down = b.some((n) => n.hint!.who === 1);
      (down ? low : high).push(wait);
      if (down) { groups.set(run + 1, (groups.get(run + 1) ?? 0) + 1); run = 0; vlow += Math.max(...b.map((n) => n.vel)); } else { run++; vhigh += Math.max(...b.map((n) => n.vel)); }
      if (b.some((n) => n.role === "lead")) leads++;
    }
    const tune = notes.filter((n) => n.role === "lead" && n.hint!.who === 2);
    const seen = new Set<string>();
    for (let i = 1; i < tune.length; i++) {
      const d = Math.abs(tune[i]!.midi - tune[i - 1]!.midi);
      moves.push(d); if (d === 0) same++; else if (d <= 2) steps++; else if (d <= 5) leaps++; else jumps++;
      if (i < 2) continue;
      const iv = (j: number): number => Math.sign(tune[j]!.midi - tune[j - 1]!.midi) * Math.ceil(Math.abs(tune[j]!.midi - tune[j - 1]!.midi) / 2);
      const k3 = `3:${iv(i - 1)},${iv(i)}`;
      pairs++; if (seen.has(k3)) back3++; seen.add(k3);
      if (i < 3) continue;
      const k = [1, 2, 3].map((j) => Math.sign(tune[i - 3 + j]!.midi - tune[i - 4 + j]!.midi) * Math.ceil(Math.abs(tune[i - 3 + j]!.midi - tune[i - 4 + j]!.midi) / 2)).join();
      triples++; if (seen.has(k)) back++; seen.add(k);
    }
    const bass = notes.filter((n) => n.role === "bass");
    for (const n of notes) {
      who[n.hint!.who!]!++;
      const r = range[n.hint!.who!]!; r[0] = Math.min(r[0], n.midi); r[1] = Math.max(r[1], n.midi);
      if (n.role !== "lead") continue;
      checked++;
      // Everything struck since the last low bar that's still ringing.
      const from = bass.filter((b) => b.at <= n.at + 0.06).at(-1)?.at ?? 0;
      if (notes.some((o) => o !== n && o.hint!.who === 0 && o.at >= from - 0.02 && o.at <= n.at + 0.1 && Math.abs(o.midi - n.midi) === 1)) grind++;
    }
  }
  const pct = (a: number, b: number): string => `${((100 * a) / Math.max(1, b)).toFixed(0)}%`;
  console.log(`== ${site}`);
  console.log(`  onsets/s first 10 s ${mean(rate).toFixed(2)}, last 15 s of the long ones ${mean(lateRate).toFixed(2)}; ${onsets} in prose, one in ${(onsets / land).toFixed(1)} lands`);
  console.log(`  wait before the low hand ${mean(low).toFixed(3)} s, before the light ones ${mean(high).toFixed(3)} s; vel ${(vlow / low.length).toFixed(2)} / ${(vhigh / high.length).toFixed(2)}`);
  console.log(`  low hand every ${[...groups].sort((a, b) => a[0] - b[0]).map(([k, n]) => `${k}: ${pct(n, low.length)}`).join("  ")}`);
  console.log(`  tune on ${pct(leads, onsets)} of strokes; same ${pct(same, moves.length)} steps ${pct(steps, moves.length)} skips ${pct(leaps, moves.length)} leaps ${pct(jumps, moves.length)}; a shape comes back: of 3 notes ${pct(back3, pairs)}, of 4 ${pct(back, triples)}`);
  console.log(`  notes vibes/marimba/kalimba ${who.join("/")}, ranges ${range.map((r) => r.join("-")).join(" ")}; tune a semitone from a ringing bar ${pct(grind, checked)}`);
}
