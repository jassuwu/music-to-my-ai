import type { Direction } from "../../core/types";
import { BreathComposer } from "./compose";
import { Reeds } from "./reeds";

/** Four clarinets on one pair of lungs. The text is the air. */
export const breath: Direction = {
  id: "breath",
  name: "breath",
  about: "four soft clarinets. the words are the air.",
  packs: [],
  compose: (seed) => new BreathComposer(seed),
  build: (rate, _packs, seed) => new Reeds(rate, seed),
};
