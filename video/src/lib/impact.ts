/**
 * How hard the film is being hit right now, 0-1.
 *
 * Read off the score rather than authored: a note's weight in the picture is
 * the gain the mapping gave it, decaying at roughly the rate its envelope does.
 * Only the tail of the flood reaches 1, which is correct. Those are the Chunks
 * heavy enough for the mapping to hand them an octave drop and a sub-octave at
 * once, and they are the loudest thing in the film.
 */
import { SCORE } from "../score.generated";

const DECAY = 0.42;
/** Enough headroom that ordinary prose hits sit low and the flush stands alone. */
const FULL_SCALE = 3.2;

export function impactAt(t: number): number {
  let strongest = 0;
  for (const note of SCORE) {
    if (note.t > t) break;
    if (note.silent) continue;
    const age = t - note.t;
    if (age > DECAY * 3) continue;
    // An ordinary Chunk is a tap, not an event. Sub-octaves are the exception:
    // the mapping only writes one under a Chunk past 318 characters, so their
    // presence is the signal that this is the heavy end of the flood.
    const weight = note.sub ? 1 : Math.min(1, note.gain / FULL_SCALE) * 0.3;
    const hit = weight * Math.exp(-age / DECAY);
    if (hit > strongest) strongest = hit;
  }
  return Math.min(1, strongest);
}
