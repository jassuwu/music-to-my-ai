/**
 * bun lab/breath/health.ts
 *
 * Every reply, every pace, a few seeds. Rebuilds who is holding what from the
 * notes alone, the way the instrument does, and counts what a teacher would
 * circle: grinding, crossed parts, parallels, parts that lean and never come
 * down, chords that aren't in tune.
 */
import { Glob } from "bun";
import { AT_HAND, type Gesture, type Note } from "../../src/core/types";
import { BreathComposer } from "../../src/directions/breath/compose";
import { compose } from "../../src/stage/perform";
import { events, recording } from "../streams";

export interface Moment { at: number; until: number; hold: (number | null)[]; moved: number[]; cause: number }

/** What's sounding between one onset and the next. Chairs S A T B X. */
export function moments(gestures: readonly Gesture[]): Moment[] {
  const hold: (number | null)[] = [null, null, null, null, null];
  const until = [Infinity, Infinity, Infinity, Infinity, Infinity];
  const out: Moment[] = [];
  for (const g of gestures) {
    const last = out[out.length - 1];
    if (last) last.until = g.at;
    if (g.type === "damp") {
      hold.fill(null);
      continue;
    }
    const h = g.hint ?? {};
    const chair = h.chair ?? 0;
    for (let i = 0; i < 5; i++) {
      if ((((h.leave ?? 0) >> i) & 1 && i !== chair) || until[i]! < g.at) hold[i] = null;
      const t = h[`t${i}`];
      if (t !== undefined && hold[i] !== null && Math.abs(t - hold[i]!) < 0.5) hold[i] = t;
    }
    hold[chair] = g.midi;
    until[chair] = g.at + g.hold;
    if (last && g.at - last.at < 0.075) {
      last.hold = [...hold];
      last.moved.push(chair);
      last.until = g.at + 0.075;
    } else out.push({ at: g.at, until: g.at + 1, hold: [...hold], moved: [chair], cause: (g as Note).cause });
  }
  return out;
}
const mod12 = (n: number): number => ((n % 12) + 12) % 12;
const JUST = [0, 11.7, 3.9, 15.6, -13.7, -2, -9.8, 2, 13.7, -15.6, 17.6, -11.7];

if (import.meta.main) {
  const ids = [...new Glob("*.md").scanSync(`${import.meta.dir}/../replies`)].map((f) => f.slice(0, -3)).sort();
  const flag = (name: string, or: number): number => (process.argv.includes(name) ? Number(process.argv[process.argv.indexOf(name) + 1]) : or);
  const scene = { ...AT_HAND, near: flag("--near", 1), tired: flag("--tired", 0) };
  const sites = process.argv.includes("--lumps") ? ["frames", "instant"] : ["claude", "chatgpt"];
  let time = 0;
  const count = [0, 0, 0, 0, 0, 0];
  const bad = new Map<string, { t: number; ex: string[] }>();
  const note = (what: string, t: number, ex: string): void => {
    const b = bad.get(what) ?? { t: 0, ex: [] };
    b.t += t;
    if (b.ex.length < 4 && t > 0.15) b.ex.push(ex);
    bad.set(what, b);
  };
  let [turns, late, down, steps, leaps, same, parallels, pairs] = [0, 0, 0, 0, 0, 0, 0, 0];
  const off: number[] = [];
  for (const id of ids) for (const site of sites) for (const seed of [1, 2, 3, 4, 5]) {
    const ev = events(await recording(id, { site, seed }), 0.5, id, seed);
    const c = new BreathComposer(seed);
    c.trace = (_, w) => {
      if (/^[IViv]+\d? > /.test(w)) turns++;
      if (/^late/.test(w)) late++;
    };
    const g = compose(c, ev, () => scene);
    const ms = moments(g);
    let was: Moment | null = null;
    for (const m of ms) {
      const dt = Math.min(1.5, m.until - m.at);
      const on = m.hold.map((x, i) => [x, i] as const).filter((x): x is readonly [number, number] => x[0] !== null);
      time += dt;
      count[on.length]! += dt;
      for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
        const [a, ca] = on[i]!;
        const [b, cb] = on[j]!;
        const gap = Math.round(a) - Math.round(b);
        const where = `${id}/${site}/${seed}@${m.at.toFixed(2)} ${"SATBX"[ca]}${Math.round(a)} ${"SATBX"[cb]}${Math.round(b)}`;
        if (Math.abs(gap) === 1) note("a semitone apart", dt, where);
        else if (Math.abs(gap) === 13) note("a minor ninth apart", dt, where);
        else if (gap === 0 && cb < 4) note("two on one note", dt, where);
        else if (gap < 0 && cb < 4) note("crossed", dt, where);
        if (Math.abs(gap) === 2 && Math.min(a, b) < 55) note("a tone apart, low", dt, where);
        if (Math.abs(gap) === 6) note("a tritone apart", dt, where);
        if ([3, 4, 5, 7, 8, 9].includes(mod12(gap)) && ca < 4 && cb < 4) off.push(Math.abs((a - b - gap) * 100 - (JUST[mod12(gap)]! > 0 || true ? JUST[mod12(gap)]! : 0)));
        if (was && cb < 4) {
          const [x, y] = [was.hold[ca], was.hold[cb]];
          if (x !== null && x !== undefined && y !== null && y !== undefined && Math.round(x) !== Math.round(a) && Math.round(y) !== Math.round(b)) {
            pairs++;
            const before = Math.round(x) - Math.round(y);
            if (mod12(before) === mod12(gap) && (mod12(gap) === 7 || mod12(gap) === 0) && Math.sign(a - x) === Math.sign(b - y)) {
              parallels++;
              note(`parallel ${mod12(gap) === 7 ? "fifths" : "octaves"} ${"SATBX"[ca]}${"SATBX"[cb]}`, 0.2, where);
            }
          }
        }
      }
      if (was && was.hold[0] !== null && m.hold[0] !== null && m.moved.includes(0)) {
        const d = Math.abs(Math.round(m.hold[0]!) - Math.round(was.hold[0]!));
        if (d === 0) same++;
        else if (d <= 2) steps++;
        else if (d > 5) leaps++;
        else down++;
      }
      was = m;
    }
  }
  const pc = (x: number, of = time): string => `${((100 * x) / of).toFixed(1)}%`;
  console.log(`${(time / 60).toFixed(0)} minutes. parts sounding: ${count.map((t, i) => `${i}: ${pc(t)}`).join("  ")}`);
  console.log(`${turns} turns of harmony, ${pc(late, turns)} with somebody late`);
  const tune = steps + leaps + down + same;
  console.log(`tune: ${pc(steps, tune)} by step, ${pc(down, tune)} by thirds and fourths, ${pc(leaps, tune)} wider, ${pc(same, tune)} repeated`);
  console.log(`parallel fifths and octaves: ${pc(parallels, pairs)} of ${pairs} pairs moving together`);
  off.sort((a, b) => a - b);
  console.log(`cents from pure: median ${off[off.length >> 1]!.toFixed(1)}, p90 ${off[Math.floor(off.length * 0.9)]!.toFixed(1)}, p99 ${off[Math.floor(off.length * 0.99)]!.toFixed(1)}`);
  for (const [k, v] of [...bad].sort((a, b) => b[1].t - a[1].t)) console.log(`${k.padEnd(22)} ${pc(v.t).padStart(6)} of the time   ${v.ex.join("   ")}`);
}
