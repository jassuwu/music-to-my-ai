import type { Direction } from "../../core/types";
import { RagaComposer } from "./composer";
import { RagaInstrument } from "./instrument";

/** One long-necked string, playing the raga that belongs to the hour. */
export const raga: Direction = {
  id: "raga",
  name: "raga",
  about: "one long string, playing the raga that belongs to the hour.",
  packs: [],
  compose: (seed) => new RagaComposer(seed),
  build: (rate, _packs, seed) => new RagaInstrument(rate, seed),
};
