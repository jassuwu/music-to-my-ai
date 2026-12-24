import type { Agent } from "./feed";

/**
 * Where everyone sits, and who there's room to draw. Pure, like the house: the
 * page asks, and does what it says.
 */

/** This many talking is company. Each one more and everybody moves back a little. */
const COMPANY = 3;

/**
 * How near someone is, 0 the next room to 1 in front of you. The directions
 * play further off as softer and fewer notes, so a crowd thins itself.
 */
export function near(a: Pick<Agent, "id" | "of">, picked: string | null, talking = 1): number {
  if (picked === null) return a.of ? 0.2 : Math.max(0.4, 0.75 - 0.06 * Math.max(0, talking - COMPANY));
  if (a.id === picked) return 1;
  if (a.of === picked) return 0.5;
  return a.of ? 0.08 : 0.35;
}

export interface Seen extends Agent {
  /** When it last said something, seconds. */
  readonly spoke: number;
}

/** Leave a line up this long after its last word before giving its place away. */
const LINGER = 40;
/** After this it's not worth a line even if there's room. Unless it's waiting for you. */
const OVER = 10 * 60;

/**
 * Whoever needs you, then whoever has a line already, then whoever spoke last.
 * In the order they turned up, helpers under whoever they're helping, so lines
 * don't jump about.
 */
export function lines(all: readonly Seen[], most: number, now: number, up: ReadonlySet<string>, picked: string | null): Seen[] {
  const rank = (a: Seen): number =>
    a.id === picked ? 4 : a.doing === "yours" ? 3 : up.has(a.id) && now - a.spoke < LINGER ? (a.of ? 1.5 : 2) : a.of ? 0 : 1;
  const order = (a: Seen): number => Number((a.of ?? a.id).slice(1)) * 1e6 + (a.of ? Number(a.id.slice(1)) : 0);
  return all
    .filter((a) => a.id === picked || a.doing === "yours" || now - a.spoke < OVER)
    .sort((a, b) => rank(b) - rank(a) || b.spoke - a.spoke)
    .slice(0, most)
    .sort((a, b) => order(a) - order(b));
}
