import type { Direction } from "../core/types";
import { fingers } from "./fingers";
import { v1 } from "./v1";

/** Every answer to "what should this sound like". Adding one is a line here. */
export const DIRECTIONS: readonly Direction[] = [v1, fingers];

export const direction = (id: string): Direction => {
  const d = DIRECTIONS.find((x) => x.id === id);
  if (!d) throw new Error(`no direction called ${id}`);
  return d;
};
