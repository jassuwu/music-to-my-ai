/**
 * bun lab/fingers/check.ts [seeds]
 *
 * Every rule in docs/sound.md that lives in the notes, as numbers, over every
 * recording at every pace. No sound is made. Then the tune, held up against how
 * tunes people actually sing tend to move.
 */
import { AT_HAND, type Gesture, type Note, type ReplyEvent, type Scene } from "../../src/core/types";
import { compose } from "../../src/stage/perform";
import { events, recording } from "../streams";
import { Fingers, HOW } from "../../src/directions/fingers/composer";
import { playable } from "../../src/directions/fingers/fretboard";
import type { Song } from "../../src/directions/fingers/song";
import { lines } from "./tab";

export interface Take {
  readonly heard: readonly ReplyEvent[];
  readonly gestures: readonly Gesture[];
  readonly notes: readonly Note[];
  readonly song: Song;
}

export async function take(reply: string, site: string, seed: number, scene: Partial<Scene> = {}): Promise<Take> {
  const heard = events(await recording(reply, { site }), 0.5);
  const composer = new Fingers(seed);
  const gestures = compose(composer, heard, () => ({ ...AT_HAND, ...scene }), 12);
  const song = (composer as unknown as { song: Song }).song;
  return { heard, gestures, notes: gestures.filter((g): g is Note => g.type === "note"), song };
}

export const quantile = (xs: readonly number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
};

/** Seconds from a text landing to the first note it caused. */
export function lags(t: Take): number[] {
  const first = new Map<number, number>();
  for (const n of t.notes) if (!first.has(n.cause)) first.set(n.cause, n.at - n.cause);
  return [...first.values()];
}

/** Most onsets in any window of `span` seconds, per second. A strum is one. */
export function rush(t: Take, span: number): number {
  const at = lines(t.gestures).map((l) => l.at);
  let most = 0;
  for (let i = 0, j = 0; i < at.length; i++) {
    while (at[i]! - at[j]! > span) j++;
    most = Math.max(most, i - j + 1);
  }
  return most / span;
}

/** Times no left hand could have been where the notes say it was. */
export function impossible(t: Take): number {
  // A string nobody has played, or that was let go, asks nothing of the hand.
  const now = [-1, -1, -1, -1, -1, -1];
  const { capo } = t.song;
  let bad = 0;
  for (const n of t.notes) {
    const h = n.hint!;
    if (h.how === HOW.hush || h.how === HOW.touch) continue;
    for (let s = 0; s < 6; s++) if ((h.lift! >> s) & 1) now[s] = -1;
    now[h.string!] = h.fret! - capo;
    if (!playable(now, capo)) bad++;
  }
  return bad;
}

if (import.meta.main) {
  const seeds = Number(process.argv[2] ?? 12);
  const sites = ["claude", "chatgpt", "frames", "instant"];
  const replies = ["essay", "question", "list", "code", "thinking"];
  const move = { same: 0, step: 0, third: 0, leap: 0, all: 0, saw: 0, turn: 0 };
  const ranges: number[] = [];
  console.log("reply     pace      hits/s notes/s  lag p50 p95 max ms   rush 1s 2s   lead inner bass   hand");
  for (const reply of replies) {
    for (const site of sites) {
      const all = await Promise.all(Array.from({ length: seeds }, (_, i) => take(reply, site, i + 1)));
      const lag = all.flatMap(lags).map((x) => x * 1000);
      const share = (r: string): number => all.reduce((a, t) => a + t.notes.filter((n) => n.role === r).length, 0) / all.reduce((a, t) => a + t.notes.length, 0);
      const length = all[0]!.heard[all[0]!.heard.length - 1]!.at - 0.5;
      const mean = (f: (t: Take) => number): number => all.reduce((a, t) => a + f(t), 0) / all.length;
      const bad = all.reduce((a, t) => a + impossible(t), 0);
      console.log(
        reply.padEnd(9), site.padEnd(9),
        (mean((t) => new Set(t.notes.map((n) => n.cause)).size) / length).toFixed(1).padStart(5),
        (mean((t) => lines(t.gestures).length) / length).toFixed(1).padStart(7),
        ` ${quantile(lag, 0.5).toFixed(0).padStart(8)} ${quantile(lag, 0.95).toFixed(0).padStart(3)} ${Math.max(...lag).toFixed(0).padStart(3)}`.padEnd(20),
        `${Math.max(...all.map((t) => rush(t, 1))).toFixed(0).padStart(9)} ${Math.max(...all.map((t) => rush(t, 2))).toFixed(1)}`,
        `    ${(share("lead") * 100).toFixed(0)}%  ${(share("inner") * 100).toFixed(0)}%  ${(share("bass") * 100).toFixed(0)}%`,
        "  ", bad ? `IMPOSSIBLE ${bad}` : "ok",
      );
      if (reply === "code" || reply === "list" || site === "instant") continue;
      for (const t of all) {
        const line = t.notes.filter((n) => n.role === "lead" && n.cause < t.heard[t.heard.length - 1]!.at).map((n) => n.midi);
        ranges.push(Math.max(...line) - Math.min(...line));
        for (let i = 1; i < line.length; i++) {
          const d = line[i]! - line[i - 1]!;
          const a = Math.abs(d);
          move.all++;
          if (a === 0) move.same++;
          else if (a <= 2) move.step++;
          else if (a <= 4) move.third++;
          else move.leap++;
          if (i > 1) {
            const was = line[i - 1]! - line[i - 2]!;
            if (was * d < 0) move.turn++;
            if (d === -was && a > 0) move.saw++;
          }
        }
      }
    }
  }
  const pct = (x: number): string => `${((100 * x) / move.all).toFixed(0)}%`;
  console.log(`tune: repeats ${pct(move.same)}, steps ${pct(move.step)}, thirds ${pct(move.third)}, leaps ${pct(move.leap)}, turns ${pct(move.turn)}, there-and-back ${pct(move.saw)}, range ${quantile(ranges, 0.5)} semitones`);
}
