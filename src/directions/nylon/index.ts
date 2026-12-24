import type { Direction } from "../../core/types";
import { Fingers } from "./composer";
import { Guitar } from "./guitar";

/** A nylon-string guitar, fingerpicked, on a porch. */
export const nylon: Direction = {
  id: "nylon",
  name: "nylon",
  about: "a nylon guitar on a porch. plucked, dry, a bit sunny.",
  packs: ["nylon"],
  compose: (seed) => new Fingers(seed),
  build: (rate, packs) => new Guitar(rate, packs.get("nylon")!),
};
