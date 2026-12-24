import { describe, expect, test } from "bun:test";
import type { Note } from "../src/core/types";
import { unfold } from "../lab/replay";
import { FRONT, recording } from "../lab/streams";
import type { Surface } from "../src/look/surface";
import { Writing } from "../site/writing";
import { CHOICES } from "../src/directions";
import { score } from "../src/stage/perform";

/** A surface that remembers what was written on it. Letters are half as wide as they're tall. */
function page(wide: number, tall: number): Surface & { words: { text: string; x: number; y: number; colour: string }[]; lights: [number, number][]; slid: number } {
  let size = 10;
  let colour = "";
  const it = {
    words: [] as { text: string; x: number; y: number; colour: string }[], lights: [] as [number, number][], slid: 0,
    wide, tall, dpr: 1, size: 0, still: false, down: 0, lit: 1, paper: { width: wide, height: tall },
    pen: {
      set font(f: string) { size = Number(/([\d.]+)px/.exec(f)![1]); },
      set fillStyle(c: string) { colour = c; },
      setTransform() {}, beginPath() {}, roundRect() {}, fill() {}, fillRect() {}, strokeText() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      clearRect: () => (it.words = []),
      measureText: (s: string) => ({ width: s.length * size * 0.5 }),
      fillText: (text: string, x: number, y: number) => it.words.push({ text, x, y, colour }),
    },
    resize: () => false, written() {}, slide(by: number) { it.slid += by; }, frame() {},
    light(x: number, y: number) { it.lights.push([x, y]); },
  };
  return it as never;
}

describe.each([["a laptop", 1440, 900, [138, 144, 190]], ["a phone", 390, 780, [132, 20, 210]]] as const)("the words on %s", (_, wide, tall, margin) => {
  test.each(["front:hello", "front:think", "front:code", "front:ask", "front:poem", "code", "essay", "list", "table", "agent"])("%s", async (which) => {
    const id = which.replace("front:", "");
    const rec = await recording(id, {}, id === which ? undefined : FRONT);
    const { arrivals, events } = unfold(rec, 0, "a", 5);
    const g = page(wide, tall);
    const w = new Writing(g, margin);
    w.set(arrivals);
    const notes = score(CHOICES[0]!, events, 1, () => ({ near: 1, tired: 0, voices: 1, seat: 0, hour: 10 })).filter((n): n is Note => n.type === "note");
    let i = 0;
    const end = events[events.length - 1]!.at + 1.5;
    for (let t = 0; t < end; t += 1 / 60) {
      w.reveal(t);
      for (; i < notes.length && notes[i]!.at <= t; i++) (w.sound(notes[i]!), w.colour(notes[i]!));
      w.follow(1 / 60, 0, false);
    }
    expect(w.done).toBe(true);

    // The last thing said is in sight, above the buttons and below the title.
    const last = g.words[g.words.length - 1]!;
    expect(last.y - g.slid).toBeLessThan(tall - margin[2] + 1);
    expect(last.y - g.slid).toBeGreaterThan(margin[0]);
    // Nothing hangs off the side, except code, which may.
    if (id !== "code" && id !== "agent") for (const r of g.words) expect(r.x + r.text.length * g.size * 0.1).toBeLessThan(wide);
    // Every light went off somewhere, and nearly every word got the colour of a note.
    expect(g.lights.length).toBe(notes.length);
    const plain = g.words.filter((r) => r.colour === "rgb(122 116 151)");
    expect(plain.length / g.words.length).toBeLessThan(0.12);
  });
});

test("a reply too long for the page goes up, and one that fits doesn't", async () => {
  for (const [rec, goes] of [[await recording("hello", {}, FRONT), false], [await recording("long"), true]] as const) {
    const { arrivals } = unfold(rec, 0, "a", 1);
    const g = page(1440, 900);
    const w = new Writing(g, [138, 144, 190]);
    w.set(arrivals);
    w.reveal(1e9);
    for (let i = 0; i < 300; i++) w.follow(1 / 60, 0, false);
    expect(g.slid > 0).toBe(goes);
  }
});

test("the next reply doesn't drag the last one's light back down", async () => {
  const { arrivals } = unfold(await recording("long"), 0, "a", 1);
  const g = page(1440, 900);
  const w = new Writing(g, [138, 144, 190]);
  w.set(arrivals);
  w.reveal(1e9);
  for (let i = 0; i < 300; i++) w.follow(1 / 60, 0, false);
  const slid = g.slid;
  w.set(unfold(await recording("hello", {}, FRONT), 0, "b", 1).arrivals);
  w.reveal(1e9);
  for (let i = 0; i < 60; i++) w.follow(1 / 60, 0, false);
  expect(g.slid).toBeCloseTo(slid);
});

test("no letter ends up too dark to read, or left out", async () => {
  const lum = (c: string): number => [...c.matchAll(/\d+/g)].map((m) => (Number(m[0]) / 255) ** 2).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  for (const id of ["think", "hello", "code"]) {
    const { arrivals } = unfold(await recording(id, {}, FRONT), 0, "a", 1);
    const g = page(1440, 900);
    const w = new Writing(g, [138, 144, 190]);
    w.set(arrivals);
    w.reveal(1e9);
    // Every pitch there is, and then nothing for the last few words.
    for (let midi = 24; midi < 100; midi++) {
      w.colour({ type: "note", at: 0, cause: arrivals[(midi * 7) % (arrivals.length - 3)]!.at, midi, vel: 0.5, hold: 1, pan: 0, role: "lead", near: 1, stream: "a" } as unknown as Note);
      w.settle();
      for (const r of g.words) expect(lum(r.colour)).toBeGreaterThan(0.25);
    }
    expect(g.words.filter((r) => r.colour === "rgb(122 116 151)")).toEqual([]);
  }
});
