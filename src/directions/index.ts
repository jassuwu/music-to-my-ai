import type { Direction } from "../core/types";
import { felt } from "./felt";
import { v1 } from "./v1";

/** Every answer to "what should this sound like". Adding one is a line here. */
export const DIRECTIONS: readonly Direction[] = [felt, v1];

export const direction = (id: string): Direction => {
  const d = DIRECTIONS.find((x) => x.id === id);
  if (!d) throw new Error(`no direction called ${id}`);
  return d;
};
