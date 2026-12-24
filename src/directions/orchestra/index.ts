import type { Direction } from "../../core/types";
import { Conductor } from "./compose";
import { Orchestra } from "./players";

export const orchestra: Direction = {
  id: "orchestra",
  name: "orchestra",
  packs: ["orchestra"],
  compose: (seed) => new Conductor(seed),
  build: (rate, packs) => new Orchestra(rate, packs.get("orchestra")!),
};
