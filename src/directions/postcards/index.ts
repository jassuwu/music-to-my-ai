import type { Direction } from "../../core/types";
import { Postcards } from "./composer";
import { Trio } from "./trio";

/** Vibraphone, marimba, kalimba. Windows open. */
export const postcards: Direction = {
  id: "postcards",
  name: "postcards",
  about: "vibraphone, marimba, kalimba. the upbeat one.",
  packs: ["vibes", "marimba"],
  compose: (seed) => new Postcards(seed),
  build: (rate, packs) => new Trio(rate, packs.get("vibes")!, packs.get("marimba")!),
};
