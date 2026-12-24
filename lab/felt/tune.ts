/**
 * Is there a tune, and does it come back? On paper, over many replies.
 *
 *   bun lab/felt/tune.ts essay 1 [direction]          the melody, with the words over it
 *   bun lab/felt/tune.ts --all 12 felt,postcards      the numbers, 24 replies by that many seeds
 */
import type { Note, ReplyEvent, Stroke } from "../../src/core/types";
import { AT_HAND } from "../../src/core/types";
import { direction } from "../../src/directions";
import { rng } from "../../src/music/rng";
import { compose } from "../../src/stage/perform";
import { FRONT, recording, unfold } from "../streams";

export const REPLIES = (
  "essay,question,why,email,list,poem,done,which,research,error,yes,refactor,plan,table,thinking,agent," +
  "f:hello,f:done,f:ask,f:talk,f:list,f:poem,f:think,f:stuck"
).split(",");
const NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const name = (m: number): string => `${NAMES[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;

async function play(id: string, reply: string, seed: number) {
  const rec = await (reply.startsWith("f:") ? recording(reply.slice(2), {}, FRONT) : recording(reply));
  const { arrivals, events } = unfold(rec, 0.5, rec.id, seed);
  const c = direction(id).compose(seed) as ReturnType<ReturnType<typeof direction>["compose"]> & { trace?: (at: number, what: string) => void };
  const trace: { at: number; what: string; n: number }[] = [];
  if ("trace" in c) c.trace = (at, what) => trace.push({ at, what, n: trace.length });
  const notes = compose(c, events, () => AT_HAND).filter((g): g is Note => g.type === "note");
  return { arrivals, events, notes, trace, end: events[events.length - 1]!.at };
}
const isStroke = (e: ReplyEvent): e is Stroke => e.type === "stroke";
const median = (x: number[]): number => [...x].sort((a, b) => a - b)[x.length >> 1] ?? NaN;
/** Seconds and thirds and fourths, whichever kind: the same shape a step along is the same shape. */
const size = (semis: number): number => Math.sign(semis) * Math.round(Math.abs(semis) / 1.75);

export async function measure(id: string, seeds: number): Promise<Record<string, number>> {
  const t: Record<string, number> = {};
  const add = (k: string, v = 1): void => void (t[k] = (t[k] ?? 0) + v);
  const heads: { head: number[][]; rest: number[][] }[] = [];
  for (const reply of REPLIES) for (let seed = 1; seed <= seeds; seed++) {
    const { events, notes, trace, end } = await play(id, reply, seed);
    const strokes = events.filter(isStroke);
    const placeAt = (at: number): string => strokes.findLast((s) => s.at <= at + 1e-6)?.place ?? "";
    const all = notes.filter((n) => n.role === "lead" && n.at < end - 1e-6 && !(n.hint?.dry));
    const tune = all.filter((n) => ["prose", "quote", "heading", ""].includes(placeAt(n.cause)));
    add("notes", tune.length);
    // The time prose was being written.
    let secs = 0;
    strokes.forEach((s, i) => { if (s.place === "prose" || s.place === "quote") secs += Math.min(1.2, (strokes[i + 1]?.at ?? end) - s.at); });
    add("secs", secs);
    for (let i = 1; i < tune.length; i++) {
      const d = Math.abs(Math.round(tune[i]!.midi - tune[i - 1]!.midi));
      add("moves");
      if (d === 0) add("same");
      else if (d <= 2) add("steps");
      else if (d > 5) add("leaps");
    }
    // What the composer meant: a phrase begun, and whether it got as far as somewhere to stop.
    const phrases = trace.filter((x) => x.what.startsWith("phrase"));
    phrases.forEach((p, k) => {
      const next = phrases[k + 1];
      const until = next ? next.at : end + 0.001;
      const said = tune.filter((n) => n.at >= p.at - 1e-6 && n.at < until - 1e-6).length;
      if (!said) return;
      const came = trace.find((x) => x.n > p.n && (!next || x.n < next.n) && /^(lands|closes|rests|asks|home|doorstep)$/.test(x.what));
      add("phrases");
      if (came) add("came");
      // The end of the reply has a note of its own to come down on.
      if (came && said + (/^(home|doorstep)$/.test(came.what) ? 1 : 0) >= 3) add("reached");
      if (said >= 3) add("three");
    });
    // What a listener gets at a full stop: a tune note, by step, that's left to stand.
    const usual = median(tune.slice(1).map((n, i) => n.at - tune[i]!.at));
    for (const s of strokes) if (s.place === "prose" && s.stop === "sentence") {
      const i = tune.findIndex((n) => n.at >= s.at - 0.01 && n.at < s.at + 0.16);
      add("stops");
      if (i < 1) continue;
      add("stopSung");
      const d = Math.abs(Math.round(tune[i]!.midi - tune[i - 1]!.midi));
      if (d === 1 || d === 2) add("stopStep");
      const stays = (tune[i + 1]?.at ?? end + 3) - tune[i]!.at;
      if ((d === 1 || d === 2) && stays > usual * 1.15) add("stopLands");
    }
    // Three moves in a row, each with how long it took next to the one before.
    if (tune.length >= 6) {
      const moves = tune.slice(1).map((n, i) => ({ d: size(n.midi - tune[i]!.midi), g: n.at - tune[i]!.at }));
      const count = (m: typeof moves, lilt: boolean): [number, number] => {
        const seen = new Set<string>();
        let again = 0;
        for (let i = 2; i < m.length; i++) {
          const w = m.slice(i - 2, i + 1);
          const beat = (a: number, b: number): string => (a > 1.45 * b ? "l" : b > 1.45 * a ? "s" : "=");
          const k = `${w.map((x) => x.d).join()}${lilt ? beat(w[1]!.g, w[0]!.g) + beat(w[2]!.g, w[1]!.g) : ""}`;
          if (seen.has(k)) again++;
          seen.add(k);
        }
        return [again, Math.max(0, m.length - 2)];
      };
      const r = rng(seed * 7 + 1);
      for (const lilt of [false, true]) {
        const k = lilt ? "idea" : "shape";
        const [a, n] = count(moves, lilt);
        add(k, a);
        add(`${k}Of`, n);
        for (let q = 0; q < 20; q++) {
          const s = [...moves];
          for (let i = s.length - 1; i > 0; i--) {
            const j = Math.floor(r() * (i + 1));
            [s[i], s[j]] = [s[j]!, s[i]!];
          }
          add(`${k}Shuffled`, count(s, lilt)[0] / 20);
        }
      }
      const three = moves.slice(2).map((_, i) => moves.slice(i, i + 3).map((x) => x.d));
      if (three.length > 6) heads.push({ head: three.slice(0, 3), rest: three.slice(4) });
    }
  }
  // Does what it opened with come back later on, note for note or with one thing changed at the end of it?
  // And does what some other reply opened with?
  const same = (a: number[], b: number[]): boolean => a[0] === b[0] && a[1] === b[1] && (a[2] === b[2] || (Math.abs(a[2]!) <= 1 && Math.abs(b[2]!) <= 1));
  const comes = (head: number[][], rest: number[][]): number => rest.filter((w) => head.some((h) => same(h, w))).length;
  let back = 0;
  let times = 0;
  let chance = 0;
  let timesChance = 0;
  heads.forEach((h, i) => {
    const n = comes(h.head, h.rest);
    times += n;
    if (n) back++;
    for (let k = 1; k <= 10; k++) {
      const o = comes(heads[(i + k * 13) % heads.length]!.head, h.rest);
      timesChance += o / 10;
      if (o) chance += 0.1;
    }
  });
  const pct = (a = 0, b = 1): number => Math.round((1000 * a) / b) / 10;
  return {
    "tune notes a minute of prose": Math.round((60 * t.notes!) / t.secs!),
    "phrases begun": t.phrases ?? 0,
    "  came to rest somewhere %": pct(t.came, t.phrases),
    "  and were three notes or more by then %": pct(t.reached, t.phrases),
    "  three notes or more %": pct(t.three, t.phrases),
    "full stops": t.stops!,
    "  with a tune note on them %": pct(t.stopSung, t.stops),
    "  reached by step and left to stand %": pct(t.stopLands, t.stops),
    "moves by step %": pct(t.steps, t.moves),
    "the same note again %": pct(t.same, t.moves),
    "leaps over a fourth %": pct(t.leaps, t.moves),
    "shapes heard before %": pct(t.shape, t.shapeOf),
    "  shuffled": pct(t.shapeShuffled, t.shapeOf),
    "shapes and rhythm heard before %": pct(t.idea, t.ideaOf),
    "  shuffled ": pct(t.ideaShuffled, t.ideaOf),
    "replies long enough to look back": heads.length,
    "  their opening comes back %": pct(back, heads.length),
    "  somebody else's opening does %": pct(chance, heads.length),
    "  times a reply": Math.round((100 * times) / heads.length) / 100,
    "  times a reply, somebody else's": Math.round((100 * timesChance) / heads.length) / 100,
  };
}

async function print(reply: string, seed: number, id: string): Promise<void> {
  const { arrivals, events, notes, trace, end } = await play(id, reply, seed);
  const strokes = events.filter(isStroke);
  console.log(`${id} ${reply} #${seed}`);
  const times = [...new Set(strokes.map((s) => s.at)), end];
  times.forEach((at, i) => {
    const next = times[i + 1] ?? Infinity;
    const here = notes.filter((n) => n.cause >= at - 1e-6 && n.cause < next - 1e-6);
    const words = at === end ? "(end)" : arrivals.filter((a) => a.at === at).map((a) => a.text).join("").replace(/\n+/g, " / ");
    const say = (role: string): string => here.filter((n) => n.role === role).map((n) => name(n.midi)).join(" ");
    const why = trace.filter((x) => x.at >= at - 1e-6 && x.at < next - 1e-6).map((x) => x.what).join(" | ");
    console.log(`${at.toFixed(2).padStart(6)}  ${words.slice(0, 46).padEnd(47)}${say("lead").padEnd(10)}${say("bass").padEnd(8)}${say("inner").padEnd(20)}${why}`);
  });
}

if (import.meta.main) {
  const [a, b, c] = process.argv.slice(2);
  if (a === "--all") {
    const ids = (c ?? "felt").split(",");
    const rows = await Promise.all(ids.map((id) => measure(id, Number(b ?? 12))));
    console.log("".padEnd(40) + ids.map((x) => x.padStart(11)).join(""));
    for (const k of Object.keys(rows[0]!)) console.log(k.padEnd(40) + rows.map((r) => String(r[k]).padStart(11)).join(""));
  } else await print(a ?? "essay", Number(b ?? 1), c ?? "felt");
}
