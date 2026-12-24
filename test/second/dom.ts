/** A pretend page and a clock turned by hand, for the watcher. */
import { Window } from "happy-dom";
import { jest } from "bun:test";
import type { Arrival } from "../../src/core/types";

export const win = new Window({ url: "https://claude.ai/chat/1" });
export const use = (): void => void Object.assign(globalThis, { window: win, document: win.document, MutationObserver: win.MutationObserver, Element: win.Element, Node: win.Node });
use();
const { Watcher } = await import("../../src/sites/watch");
const { pageFor } = await import("../../src/sites/pages");
const { SITES } = await import("../../src/sites");

export async function wait(ms: number): Promise<void> {
  const step = ms > 3000 ? 50 : 5;
  for (let t = 0; t < ms; t += step) {
    jest.advanceTimersByTime(step);
    for (let i = 0; i < 4; i++) await Promise.resolve();
  }
}
const stops: (() => void)[] = [];
export function watch(id: string) {
  const got: Arrival[] = [];
  const log: string[] = [];
  let soon = 0;
  const w = new Watcher(pageFor(SITES.find((s) => s.id === id)!), {
    soon: () => soon++, begin: () => log.push("begin"), arrive: (a) => got.push(a), end: (_, how) => log.push(how),
  });
  stops.push(w.start());
  return { w, got, log, text: () => got.map((a) => a.text).join(""), soon: () => soon };
}
export function el(html: string, into: Element = document.body): Element {
  const box = document.createElement("div");
  box.innerHTML = html;
  const first = box.firstElementChild!;
  into.appendChild(first);
  return first;
}
export async function say(into: Element, text: string, gap = 40): Promise<void> {
  for (const word of text.split(/(?<= )/)) {
    into.append(word);
    await wait(gap);
  }
}
export function fresh(): void {
  use();
  jest.useFakeTimers();
  document.body.innerHTML = "";
}
export function over(): void {
  for (const stop of stops.splice(0)) stop();
  jest.useRealTimers();
}
