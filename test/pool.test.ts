import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { Window } from "happy-dom";
import { unfold } from "../lab/replay";
import { recording } from "../lab/streams";
import type { Note, Stroke } from "../src/core/types";
import { CHOICES } from "../src/directions";
import { Bars } from "../src/look/bars";
import { Pool, SIZES } from "../src/look/pool";
import type { Surface } from "../src/look/surface";
import { score } from "../src/stage/perform";

/** A surface that remembers. */
function page() {
  const it = {
    pills: [] as { x: number; y: number; w: number; h: number; colour: string }[],
    lights: [] as { x: number; y: number; reach: number; power: number }[],
    frames: [] as number[], slid: 0, colour: "", off: 0,
    wide: 332, tall: 180, dpr: 1, size: 0, still: false, down: 0, lit: 1, paper: { width: 332, height: 180 },
    pen: {
      set fillStyle(c: string) { it.colour = c; },
      setTransform: (..._: number[]) => (it.off = _[5]!), beginPath() {}, fill() {}, fillRect() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      clearRect: () => (it.pills = []),
      roundRect: (x: number, y: number, w: number, h: number) => it.pills.push({ x, y: y + it.off, w, h, colour: it.colour }),
    },
    resize: () => false, written() {}, slide(by: number) { it.slid += by; }, frame: (now: number) => it.frames.push(now),
    light: (x: number, y: number, c: number[], reach: number) => it.lights.push({ x, y, reach, power: Math.max(...c) }),
  };
  return it;
}
const globals = globalThis as Record<string, unknown>;
let win: Window;
let queue: (() => void)[] = [];
beforeEach(() => {
  jest.useFakeTimers();
  win = new Window();
  win.document.body.innerHTML = '<div id="pane"><canvas></canvas></div>';
  queue = [];
  Object.assign(globals, { window: win, requestAnimationFrame: (f: () => void) => queue.push(f) });
});
afterEach(async () => {
  jest.useRealTimers();
  delete globals.window;
  delete globals.requestAnimationFrame;
  await win.happyDOM.close();
});
const pane = (): HTMLElement => win.document.getElementById("pane") as never;
/** Sixty a second, for as long as it asks for them. Returns how many it took. */
function run(seconds: number, each: (t: number) => void = () => {}): number {
  let drawn = 0;
  for (let i = 0; i < seconds * 60; i++) {
    jest.advanceTimersByTime(1000 / 60);
    each(performance.now() / 1000);
    const now = queue.splice(0);
    drawn += now.length;
    for (const f of now) f();
  }
  return drawn;
}
const said = async (id: string, from = 0) => {
  const { events } = unfold(await recording(id), from, "a", 5);
  return {
    strokes: events.filter((e): e is Stroke => e.type === "stroke"),
    notes: score(CHOICES[0]!, events, 1).filter((n): n is Note => n.type === "note"),
    end: events.at(-1)!.at,
  };
};

describe("the popup's water", () => {
  test("is there before anything has happened", () => {
    const g = page();
    new Pool(pane(), () => 0, false, g as unknown as Surface);
    expect(g.frames.length).toBe(1);
    expect(g.lights.length).toBeGreaterThan(0);
  });

  test("slows down, lies still, and stops costing anything. And gets up again", async () => {
    const g = page();
    const pool = new Pool(pane(), () => performance.now() / 1000, false, g as unknown as Surface);
    expect(run(60)).toBeLessThan(25 * 60);
    expect(run(10)).toBe(0);
    const steps = g.frames.slice(1).map((t, i) => t - g.frames[i]!);
    expect(steps.at(-1)!).toBeLessThan(steps[100]! * 0.1);
    pool.stroke((await said("question")).strokes[0]!);
    expect(run(1)).toBeGreaterThan(50);
  });

  test("comes to rest when it's switched off, and nothing's lost", async () => {
    const g = page();
    const pool = new Pool(pane(), () => performance.now() / 1000, false, g as unknown as Surface);
    const { strokes, notes } = await said("question");
    pool.lay(strokes, notes);
    const before = g.pills.length;
    pool.on = false;
    expect(run(20)).toBeLessThan(8 * 60);
    expect(g.pills.length).toBe(before);
    pool.on = true;
    expect(run(1)).toBeGreaterThan(50);
  });

  test.each(["question", "code", "essay", "list", "table", "poem", "agent", "long"])("%s, as it's said: it all fits, the last of it's in sight, and it takes its colours", async (id) => {
    const t0 = performance.now() / 1000 + 0.1;
    const { strokes, notes, end } = await said(id, t0);
    const g = page();
    const pool = new Pool(pane(), () => performance.now() / 1000, false, g as unknown as Surface);
    const lights = g.lights.length;
    let [s, n] = [0, 0];
    run(end - t0 + 3, (now) => {
      while (s < strokes.length && strokes[s]!.at <= now) pool.stroke(strokes[s++]!);
      while (n < notes.length && notes[n]!.at <= now + 0.02) pool.note(notes[n++]!);
    });
    expect(g.lights.length).toBeGreaterThan(lights + notes.length * 0.9);
    for (const p of g.pills) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + p.w).toBeLessThanOrEqual(332 - 12);
      // Round the switch, not under it.
      if (g.slid === 0 && p.y < 38) expect(p.x + p.w).toBeLessThan(332 - 78);
    }
    const last = g.pills.at(-1)!;
    expect(last.y + last.h).toBeLessThanOrEqual(180);
    expect(last.y).toBeGreaterThan(0);
    const plain = g.pills.filter((p) => p.colour === "rgb(122 116 151)" || p.colour === "rgb(88 84 109)");
    expect(plain.length / g.pills.length).toBeLessThan(0.1);
  });

  test("one that's over is all there at once, in the colours it had", async () => {
    const { strokes, notes } = await said("essay");
    const g = page();
    const pool = new Pool(pane(), () => 0, false, g as unknown as Surface);
    pool.lay(strokes, notes);
    expect(g.pills.length).toBeGreaterThan(20);
    expect(new Set(g.pills.map((p) => p.colour)).size).toBeGreaterThan(3);
    const last = g.pills.at(-1)!;
    expect(last.y + last.h).toBeLessThanOrEqual(180);
  });

  test("verse starts each line at the edge, and code leaves no hole after it", () => {
    const bars = new Bars(SIZES, () => 316);
    const say = (words: string, more: Partial<Stroke>) =>
      bars.add({ type: "stroke", id: 0, at: 0, chars: words.length, words: words.split(" ").length, lines: 0, place: "prose", level: 0, indent: 0, opens: false, begins: false, grain: 0.5, ...more } as Stroke).bars;
    const first = say("an old pond", { opens: true, begins: true, lines: 1 });
    const second = say("a frog jumps in", { begins: true });
    expect([second[0]!.x, second[0]!.y - first[0]!.y]).toEqual([first[0]!.x, SIZES.line]);
    const code = say("return 1;", { opens: true, begins: true, place: "code", indent: 1, lines: 1 });
    expect(code[0]!.x).toBe(SIZES.pad + SIZES.dent * 2);
    const after = say("and that is it", { opens: true, begins: true });
    expect(after[0]!.y - code[0]!.y).toBeCloseTo(SIZES.line * SIZES.apart);
    expect(after[0]!.x).toBe(SIZES.pad);
  });

  test("a hand in the water lights it by how far it goes, not by how often it says so", () => {
    const g = page();
    const p = pane();
    new Pool(p, () => 0, false, g as unknown as Surface);
    const over = (steps: number): number => {
      jest.advanceTimersByTime(1000);
      const from = g.lights.length;
      for (let i = 0; i <= steps; i++) {
        p.dispatchEvent(new win.PointerEvent("pointermove", { clientX: 20 + (120 * i) / steps, clientY: 90 }) as never);
        jest.advanceTimersByTime(240 / steps);
      }
      return g.lights.slice(from).reduce((sum, l) => sum + l.power, 0);
    };
    const [few, many] = [over(12), over(48)];
    expect(few).toBeGreaterThan(0);
    expect(many / few).toBeCloseTo(1, 1);
    expect(many).toBeLessThan(1);
  });

  test("one played again is booked ahead, and each piece waits for its turn", async () => {
    const t0 = performance.now() / 1000 + 0.2;
    const { strokes, notes, end } = await said("list", t0);
    const g = page();
    const pool = new Pool(pane(), () => performance.now() / 1000, false, g as unknown as Surface);
    for (const s of strokes) pool.stroke(s);
    for (const n of notes) pool.note(n);
    run(0.1);
    expect(g.pills.length).toBe(0);
    run((end - t0) / 2);
    const half = g.pills.length;
    expect(half).toBeGreaterThan(3);
    pool.clear();
    run(2);
    expect(g.pills.length).toBe(0);
  });

  test("starting again doesn't shake the water", async () => {
    const { strokes, notes } = await said("long");
    const g = page();
    const pool = new Pool(pane(), () => 0, false, g as unknown as Surface);
    for (const s of strokes) pool.stroke(s, 0);
    run(3);
    const down = g.down;
    expect(down).toBeGreaterThan(100);
    pool.clear();
    run(0.1);
    expect(g.down).toBe(down);
    pool.lay(strokes, notes);
    expect(g.down).toBe(down);
  });

  test("reduced motion: the lights come and go, and nothing drifts or slides", async () => {
    const { strokes } = await said("long");
    const g = page();
    const pool = new Pool(pane(), () => 0, true, g as unknown as Surface);
    expect(g.still).toBe(true);
    for (const s of strokes) pool.stroke(s, 0);
    run(1 / 60);
    const slid = g.slid;
    run(1);
    expect(slid).toBeGreaterThan(100);
    expect(g.slid).toBe(slid);
  });
});
