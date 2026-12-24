import type { Direction } from "../../core/types";
import { FeltComposer } from "./compose";
import { Piano } from "./piano";

/** A soft upright, late at night, played by someone good. */
export const felt: Direction = {
  id: "felt",
  name: "felt piano",
  about: "a soft upright, late. the safe one.",
  packs: ["felt"],
  compose: (seed) => new FeltComposer(seed),
  build: (rate, packs) => new Piano(rate, packs.get("felt")!),
};
