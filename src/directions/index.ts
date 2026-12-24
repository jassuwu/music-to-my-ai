import type { Direction } from "../core/types";
import { breath } from "./breath";
import { felt } from "./felt";
import { fingers } from "./fingers";
import { postcards } from "./postcards";
import { raga } from "./raga";
import { v1 } from "./v1";

/** What it used to sound like. Kept to compare against, not offered. */
export const OLD = v1.id;

/** The ones someone can choose. The first is what a new listener hears. */
export const CHOICES: readonly Direction[] = [felt, fingers, postcards, breath, raga];

/** Every answer to "what should this sound like". */
export const DIRECTIONS: readonly Direction[] = [...CHOICES, v1];

export const direction = (id: string): Direction => {
  const d = DIRECTIONS.find((x) => x.id === id);
  if (!d) throw new Error(`no direction called ${id}`);
  return d;
};
