import type { Direction } from "../core/types";
import { orchestra } from "./orchestra";
import { ORIGINALS } from "./original";

/** The ones someone can choose. The first is what a new listener hears. */
export const CHOICES: readonly Direction[] = [orchestra, ...ORIGINALS];

export const DIRECTIONS: readonly Direction[] = CHOICES;

export const direction = (id: string): Direction => {
  const d = DIRECTIONS.find((x) => x.id === id);
  if (!d) throw new Error(`no direction called ${id}`);
  return d;
};
