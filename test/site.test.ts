import { describe, expect, test } from "bun:test";
import type { Note } from "../src/core/types";
import { unfold } from "../lab/replay";
import { FRONT, recording } from "../lab/streams";
import type { Surface } from "../src/look/surface";
import { link, opened, pasted } from "../site/link";
import { Writing } from "../site/writing";
import { CHOICES, DIRECTIONS, direction } from "../src/directions";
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

/** What's on the page once it's all there, a line at a time, left to right. */
function lines(text: string, wide = 390): string[] {
  const { arrivals } = unfold(pasted(text), 0, "a", 1);
  const g = page(wide, 780);
  const w = new Writing(g, [132, 20, 210]);
  w.set(arrivals);
  w.reveal(1e9);
  const rows = new Map<number, { text: string; x: number }[]>();
  for (const r of g.words) {
    expect(r.x).toBeGreaterThanOrEqual(-1);
    expect(r.x + r.text.length * g.size * 0.5).toBeLessThan(wide + 1);
    rows.set(Math.round(r.y), [...(rows.get(Math.round(r.y)) ?? []), r]);
  }
  return [...rows].sort((a, b) => a[0] - b[0]).map(([, r]) => r.sort((a, b) => a.x - b.x).map((x) => x.text).join(" "));
}

describe("whatever gets pasted", () => {
  test("a word longer than the page goes on to the next line", () => {
    const word = "donaudampfschifffahrtselektrizitaetenhauptbetriebswerkbauunterbeamte";
    const rows = lines(`the ${word} rang`);
    expect(rows.length).toBeGreaterThan(3);
    expect(rows.join("").replace(/ /g, "")).toBe(`the${word}rang`);
  });

  test("chinese and japanese break anywhere, and never before a full stop", () => {
    const text = "雨が降ると道路の匂いが変わる。古い石は水を吸って、少しずつ暗くなる。それから、音も変わる。";
    const rows = lines(text);
    expect(rows.length).toBeGreaterThan(2);
    expect(rows.join("").replace(/ /g, "")).toBe(text);
    for (const r of rows) expect(r).not.toMatch(/^[。、]/);
  });

  test("arabic and hebrew start from the right, in whole words", () => {
    const words = "مرحبا بالعالم هذا نص قصير".split(" ");
    expect(lines(words.join(" "), 1440).join(" ").split(" ")).toEqual([...words].reverse());
    expect(lines("שלום לכולם, מה שלומכם", 1440)[0]).toBe("שלומכם מה לכולם, שלום");
  });

  test("an emoji is never cut in half", () => {
    const text = "👩‍👩‍👧 went out 🌧️ and 🇮🇳 came back 👍🏽 ".repeat(8).trim();
    const whole = new Set([...new Intl.Segmenter().segment(text)].map((s) => s.index));
    let at = 0;
    for (const p of pasted(text).pieces) (expect(whole.has(at)).toBe(true), (at += p.text.length));
    expect(opened(link(pasted(text).pieces))!.pieces.map((p) => p.text).join("")).toBe(text);
  });

  test("a list with dots has dots, one with numbers has numbers, and a long number has room", () => {
    expect(lines("- one\n- two", 1440)).toEqual(["• one", "• two"]);
    expect(lines("1. one\n2. two", 1440)).toEqual(["1 one", "2 two"]);
    const { arrivals } = unfold(pasted("391. checked"), 0, "a", 1);
    const g = page(1440, 900);
    const w = new Writing(g, [138, 144, 190]);
    w.set(arrivals);
    w.reveal(1e9);
    const [number, word] = g.words;
    expect(number!.x + 3 * g.size * 0.5).toBeLessThan(word!.x);
  });

  test("code is code, with or without the fences", () => {
    const code = "function wait(ms) {\n  return new Promise((r) => {\n    setTimeout(r, ms);\n  });\n}";
    const py = "def wait(ms):\n    for i in range(ms):\n        yield i\n    return None";
    for (const c of [code, py, "```\n" + code + "\n```"]) expect(new Set(unfold(pasted(c), 0, "a", 1).arrivals.map((a) => a.place))).toEqual(new Set(["code"]));
    for (const c of ["one line, and that's it;", "dear all,\n\nthe pipes will be off on tuesday.\nplease fill a jug.\n\nthanks", "you wait an hour  \nfor the bus  \nthen two of them"]) expect(unfold(pasted(c), 0, "a", 1).arrivals.some((a) => a.place === "code")).toBe(false);
  });
});

test("stopped is stopped: the rest of it doesn't go on turning up", async () => {
  const { arrivals } = unfold(await recording("hello", {}, FRONT), 0, "a", 1);
  const g = page(1440, 900);
  const w = new Writing(g, [138, 144, 190]);
  w.set(arrivals);
  w.reveal(1.2);
  const there = g.words.map((r) => `${r.text}@${r.x},${r.y}`);
  w.halt();
  w.reveal(1e9);
  expect(there.length).toBeGreaterThan(1);
  expect(g.words.map((r) => `${r.text}@${r.x},${r.y}`)).toEqual(there);
  expect(w.done).toBe(true);
});

test("the words further down are drawn where the page put them, a colour for each note", () => {
  const g = page(1440, 900);
  const w = new Writing(g, [138, 144, 190]);
  w.set([]);
  const red = [1, 0.1, 0.1] as const, green = [0.1, 1, 0.1] as const;
  const sign = { x: 100, wide: 100, size: 58 };
  let letters: (typeof red | typeof green | null)[] = [red, red, green, null];
  w.signs = [
    { ...sign, id: "", text: "heading", y: 700, colours: null },
    { ...sign, id: "code", text: "code", y: 800, colours: () => letters },
    { ...sign, id: "far", text: "far", y: 4000, colours: null },
  ];
  w.draw();
  // Two letters on one note are one piece. What's off the bottom isn't drawn.
  expect(g.words.map((r) => r.text)).toEqual(["heading", "co", "d", "e"]);
  expect(g.words.map((r) => r.x)).toEqual([100, 100, 158, 187]);
  expect(new Set(g.words.map((r) => r.colour)).size).toBe(4);
  // Played again, it forgets and starts over, and it isn't mistaken for a heading.
  letters = [null, null, null, null];
  w.draw();
  expect(g.words.map((r) => r.text)).toEqual(["heading", "code"]);
  expect(g.words[1]!.colour).not.toBe(g.words[0]!.colour);
});

test("for choosing, the same reply is the same notes however often it's played", async () => {
  const rec = await recording("egg");
  for (const d of DIRECTIONS) {
    const [one, two] = ["show-1", "show-9"].map((id) => score(direction(d.id), unfold(rec, 0, id, 5).events, 5, () => ({ near: 1, tired: 0, voices: 1, seat: 0, hour: 10 })).filter((n): n is Note => n.type === "note").map((n) => [n.at, n.midi, n.role]));
    expect(one!.length).toBeGreaterThan(5);
    expect(two).toEqual(one!);
  }
});
