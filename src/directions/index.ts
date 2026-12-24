import type { Direction } from "../core/types";
import { orchestra } from "./orchestra";
import { v1 } from "./v1";

/** The ones someone can choose. The first is what a new listener hears. */
export const CHOICES: readonly Direction[] = [orchestra];

export const DIRECTIONS: readonly Direction[] = [...CHOICES, v1];

export const direction = (id: string): Direction => {
  const d = DIRECTIONS.find((x) => x.id === id);
  if (!d) throw new Error(`no direction called ${id}`);
  return d;
};
