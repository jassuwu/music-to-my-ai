/**
 * Turning the timeline back into something readable.
 *
 * A Scene's text is one string but it arrives in blocks, each with its own
 * pacing. This walks them in order, slices each to whatever its last landed
 * Chunk revealed, and merges the result back into one run.
 */
import type { Timeline } from "../timeline";

export interface Run {
  readonly text: string;
  /** True while this run is the one still growing. */
  readonly live: boolean;
}

export function runsAt(timeline: Timeline, scene: number, t: number): Run[] {
  const target = timeline.scenes[scene];
  if (!target) return [];

  const runs: Run[] = [];
  for (const block of target.blocks) {
    if (t + 1e-6 < block.start) break;

    let revealed = 0;
    for (const chunk of timeline.chunks) {
      if (chunk.t > t + 1e-6) break;
      if (chunk.block === block.id) revealed = chunk.revealed - block.offset;
    }
    if (revealed <= 0) continue;

    const text = block.text.slice(0, revealed);
    const live = t < block.end;
    const previous = runs[runs.length - 1];
    if (previous) {
      runs[runs.length - 1] = { text: previous.text + text, live };
    } else {
      runs.push({ text, live });
    }
  }
  return runs;
}

/** Prose splits into paragraphs on a blank line, the way the reply is written. */
export const paragraphsOf = (text: string): string[] =>
  text.split("\n\n").map((p) => p.replace(/^\n+/, ""));

/** How much of a string has been typed at `t`, at a fixed characters/second. */
export const typedAt = (text: string, from: number, cps: number, t: number): string =>
  t < from ? "" : text.slice(0, Math.floor((t - from) * cps));
