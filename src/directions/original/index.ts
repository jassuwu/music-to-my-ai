import type { Direction } from "../../core/types";
import { Walk, type Tuning } from "./mapping";
import { Recorded } from "./voice";

/**
 * The six voices of the first version. The numbers are its own, tuned by
 * measuring (tracker/tickets/0015).
 */
const voice = (id: string, tuning: Tuning, name = id): Direction => ({
  id,
  name,
  packs: [id],
  compose: () => new Walk(tuning),
  build: (rate, packs) => new Recorded(rate, packs.get(id)!, tuning.reverb),
});

export const kalimba = voice("kalimba", { base: 69, reverb: 0.32, release: 0.9, trim: 2.6 });

export const ORIGINALS: readonly Direction[] = [
  kalimba,
  voice("piano", { base: 60, reverb: 0.25, release: 0.95, trim: 1.6 }),
  voice("acoustic-guitar", { base: 57, reverb: 0.22, release: 1, trim: 1.33 }, "acoustic guitar"),
  voice("bass", { base: 40, reverb: 0.18, release: 0.9, trim: 0.72 }),
  voice("harp", { base: 72, reverb: 0.45, release: 1.15, trim: 2.5 }),
  voice("sitar", { base: 62, reverb: 0.35, release: 1.05, trim: 1.75 }),
];
