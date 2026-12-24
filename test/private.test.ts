import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "bun:test";
import { build, SECRET, wait, world, write } from "./world";

let w: ReturnType<typeof world>;
beforeAll(build);
beforeEach(() => void jest.useFakeTimers());
afterEach(async () => {
  jest.useRealTimers();
  await w.end();
});

describe("someone's private chat", () => {
  /** What the reader does to a piece of text. It's in a public repo, so assume they've read it. */
  const hash = (text: string, seed: number): number => {
    let h = 2166136261 ^ seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h ^= h >>> 15;
    h = Math.imul(h, 2246822507);
    h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  };

  test("the words can't be worked back out of what's sent or kept", async () => {
    w = world();
    w.host.front = 1;
    await write(w.start("content", "page-entry", 1), SECRET);
    await wait(500);
    const words = SECRET.split(/(?<= )/);
    const guesses = [...new Set([...words, ..."the a to of and in is it you that yes no cat ".split(/(?<= )/)])];
    const events = [...w.kept()!.events, ...w.sent.flatMap((m: any) => (m.event ? [m.event] : []))];
    const seed = events[0].seed as number;
    const found = events.filter((e) => e.type === "stroke" && guesses.some((g) => words.some((_, n) => Math.abs(hash(g, n ^ seed) - e.grain) < 1e-9)));
    expect(found).toHaveLength(0);
  });

  test("what's kept can't say which conversation it was", async () => {
    w = world();
    w.host.front = 1;
    const id = (n: number): string => `/chat/${Bun.hash(String(n)).toString(16).padStart(16, "0")}-0000-4000-8000-000000000000`;
    await write(w.start("content", "page-entry", 1, `https://claude.ai${id(7)}`), SECRET);
    await wait(500);
    const seen = JSON.stringify([w.sent, w.host.store]);
    expect(seen).not.toContain(id(7).slice(6, 22));
    // Someone with the history open tries every conversation in it. Plenty have to fit.
    const { seedOf } = await import("../src/extension/seed");
    const seed = w.kept()!.events[0].seed;
    const fit = Array.from({ length: 2000 }, (_, n) => n).filter((n) => seedOf(id(n)) === seed);
    expect(fit).toContain(7);
    expect(fit.length).toBeGreaterThan(3);
  });

  test("off means the page isn't read, and on means it is again", async () => {
    w = world();
    w.host.front = 1;
    const page = w.start("content", "page-entry", 1);
    await wait(20);
    expect(w.watching.has(1)).toBe(true);
    w.host.onCommand.tell("toggle");
    await wait(50);
    expect(w.watching.has(1)).toBe(false);
    w.sent.length = 0;
    await write(page, SECRET);
    expect(w.sent).toEqual([]);
    w.host.onCommand.tell("toggle");
    await wait(50);
    expect(w.watching.has(1)).toBe(true);
    await write(page, SECRET);
    await wait(300);
    expect(w.notes().length).toBeGreaterThan(5);
  });

  test("a site it's told to leave alone is left alone, and what it kept from there is gone", async () => {
    w = world();
    w.host.front = 1;
    const page = w.start("content", "page-entry", 1);
    await write(page, SECRET);
    await wait(500);
    expect(w.kept()!.from).toBe("claude");
    await w.host.make("popup").storage.local.set({ skip: ["claude"] });
    await wait(50);
    expect(w.watching.has(1)).toBe(false);
    expect(w.kept() ?? null).toBeNull();
    w.sent.length = 0;
    await write(page, SECRET);
    await wait(300);
    expect(w.sent).toEqual([]);
    expect(w.kept() ?? null).toBeNull();
  });

  test("a private window is played and not remembered", async () => {
    w = world();
    w.host.front = 1;
    w.host.hidden.add(1);
    await write(w.start("content", "page-entry", 1), SECRET);
    await wait(500);
    expect(w.notes().length).toBeGreaterThan(5);
    expect(w.kept() ?? null).toBeNull();
  });

  test("a chat page's process can't ask what another tab said", async () => {
    w = world();
    w.host.front = 1;
    await write(w.start("content", "page-entry", 1), SECRET);
    await wait(500);
    const evil = w.host.make("content", 2);
    const heard: unknown[] = [];
    let answer: unknown;
    evil.runtime.sendMessage({ to: "background", t: "hello" }).then((x: unknown) => (answer = x), () => {});
    const port = evil.runtime.connect({ name: "popup" });
    port.onMessage.addListener((m: unknown) => heard.push(m));
    evil.runtime.sendMessage({ to: "background", t: "remember", tally: null, kept: null }).catch(() => {});
    await wait(100);
    expect(answer ?? null).toBeNull();
    expect(heard).toEqual([]);
    expect(w.kept()).not.toBeNull();
  });
});

