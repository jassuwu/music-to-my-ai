/**
 * The note rules in docs/sound.md, over every reply at every pace.
 *
 *   nice bun lab/breath/rules.ts [--near 1] [--tired 0]
 */
import { Glob } from "bun";
import { AT_HAND, type Note } from "../../src/core/types";
import { BreathComposer } from "../../src/directions/breath/compose";
import { compose } from "../../src/stage/perform";
import { events, recording } from "../streams";

const flag = (name: string, or: number): number => (process.argv.includes(name) ? Number(process.argv[process.argv.indexOf(name) + 1]) : or);
const scene = { ...AT_HAND, near: flag("--near", 1), tired: flag("--tired", 0) };
const ids = [...new Glob("*.md").scanSync(`${import.meta.dir}/../replies`)].map((f) => f.slice(0, -3)).sort();
const at = (xs: number[], q: number): number => xs[Math.min(xs.length - 1, Math.floor(xs.length * q))] ?? 0;

for (const site of ["claude", "chatgpt", "frames", "instant"]) {
  let [uncaused, notes, strokes, breaths, seconds, late] = [0, 0, 0, 0, 0, 0];
  let [busy, busyIn, spread, spreadIn] = [0, "", 0, ""];
  const lag: number[] = [];
  for (const id of ids) for (const seed of [1, 2, 3]) {
    const ev = events(await recording(id, { site, seed }), 0.5, id, seed);
    const times = new Set(ev.map((e) => e.at));
    const n = compose(new BreathComposer(seed), ev, () => scene).filter((g): g is Note => g.type === "note");
    const by = new Map<number, number[]>();
    for (const x of n) {
      if (!times.has(x.cause) || x.at < x.cause - 1e-9) uncaused++;
      by.set(x.cause, [...(by.get(x.cause) ?? []), x.at]);
    }
    notes += n.length;
    strokes += ev.length - 2;
    breaths += by.size;
    seconds += ev[ev.length - 1]!.at - ev[0]!.at;
    // What's heard as one arrival: anything inside 90 ms of the last.
    const on = n.map((x) => x.at).sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1]! > 0.09);
    for (let i = 0; i < on.length; i++) {
      const many = on.filter((t) => t >= on[i]! && t < on[i]! + 2).length / 2;
      if (many > busy) [busy, busyIn] = [many, `${id}/${seed}@${on[i]!.toFixed(1)}`];
    }
    for (const [cause, xs] of by) {
      const first = Math.min(...xs) - cause;
      lag.push(first);
      if (first > 0.12) late++;
      const long = Math.max(...xs) - cause;
      if (long > spread) [spread, spreadIn] = [long, `${id}/${seed}@${cause.toFixed(1)}`];
    }
  }
  lag.sort((a, b) => a - b);
  console.log(
    `${site.padEnd(8)} notes ${notes}, uncaused ${uncaused}. ${(breaths / strokes).toFixed(2)} breaths a piece, ${(breaths / seconds).toFixed(2)} a second. ` +
      `first note: median ${(at(lag, 0.5) * 1000).toFixed(0)} ms, p95 ${(at(lag, 0.95) * 1000).toFixed(0)}, over 120: ${late}. ` +
      `last of a gesture ${(spread * 1000).toFixed(0)} ms (${spreadIn}). busiest two seconds ${busy}/s (${busyIn})`,
  );
}
