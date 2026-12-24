import type { Direction } from "../../core/types";
import { Fingers } from "./composer";
import { Guitar } from "./guitar";

/** A nylon-string guitar, fingerpicked, on a porch. */
export const fingers: Direction = {
  id: "fingers",
  name: "fingers",
  packs: ["nylon"],
  compose: (seed) => new Fingers(seed),
  build: (rate, packs) => new Guitar(rate, packs.get("nylon")!),
};
