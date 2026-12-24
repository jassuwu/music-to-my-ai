import { expect, test } from "bun:test";
import { AT_HAND } from "../src/core/types";
import { direction } from "../src/directions";
import { Band } from "../src/stage/band";
import { score } from "../src/stage/perform";
import { loadPacks } from "../lab/packs";
import { events, recording } from "../lab/streams";

const RATE = 48000;
const run = (band: Band, seconds: number): Float32Array => {
  const out = new Float32Array(Math.ceil((seconds * RATE) / 128) * 128);
  const r = new Float32Array(128);
  for (let i = 0; i < out.length; i += 128) band.render(out.subarray(i, i + 128), r, 128);
  return out;
};
const loud = (x: Float32Array): number => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);

test("plays live what perform() says it will", async () => {
  const d = direction("v1");
  const heard = events(await recording("question"), 0.5);
  const offline = score(d, heard, 1);
  const band = new Band(RATE);
  const live: number[] = [];
  band.onGesture = (g) => g.type === "note" && live.push(g.midi);
  band.use(d, await loadPacks(d.packs), 1);
  let now = 0;
  for (const e of heard) {
    run(band, e.at - now);
    now = e.at;
    band.hear(e, AT_HAND);
  }
  expect(live).toEqual(offline.filter((g) => g.type === "note").map((g) => (g as { midi: number }).midi));
});

test("silent before anything arrives, idle after it ends", async () => {
  const d = direction("v1");
  const band = new Band(RATE);
  band.use(d, await loadPacks(d.packs), 1);
  expect(loud(run(band, 1))).toBe(0);
  const e = events(await recording("question"), 1);
  band.hear(e[0]!, AT_HAND);
  band.hear(e[1]!, AT_HAND);
  expect(loud(run(band, 0.5))).toBeGreaterThan(0);
  expect(band.level().idle).toBe(false);
  band.hear(e[e.length - 1]!, AT_HAND);
  run(band, 9);
  expect(band.level().idle).toBe(true);
});

test("changing direction mid-reply fades rather than cuts", async () => {
  const d = direction("v1");
  const packs = await loadPacks(d.packs);
  const band = new Band(RATE);
  band.use(d, packs, 1);
  const e = events(await recording("question"), 0);
  band.hear(e[0]!, AT_HAND);
  band.hear(e[1]!, AT_HAND);
  const before = run(band, 0.2);
  band.use(d, packs, 2);
  const after = run(band, 0.1);
  const jump = Math.abs(after[0]! - before[before.length - 1]!);
  expect(jump).toBeLessThan(0.02);
  expect(loud(after)).toBeGreaterThan(0);
});

test("a reply that's been booked can still be moved to the next room", async () => {
  const d = direction("nylon");
  const packs = await loadPacks(d.packs);
  const near = async (moves: boolean): Promise<number[]> => {
    const band = new Band(RATE);
    const seen: number[] = [];
    band.onGesture = (g) => g.type === "note" && g.at > 3 && seen.push(g.near);
    band.use(d, packs, 1);
    for (const e of events(await recording("essay"), 0.5)) band.hear(e, AT_HAND);
    run(band, 2);
    if (moves) band.move(0);
    run(band, 4);
    return seen;
  };
  expect((await near(false)).every((n) => n === 1)).toBe(true);
  const after = await near(true);
  expect(after.length).toBeGreaterThan(3);
  expect(after.every((n) => n < 0.5)).toBe(true);
});

test("a hush stops the last chord too, not just whoever is still talking", async () => {
  for (const id of ["felt", "nylon", "postcards", "breath", "raga"]) {
    const d = direction(id);
    const band = new Band(RATE);
    band.use(d, await loadPacks(d.packs), 1);
    const heard = events(await recording("question"), 0.1);
    let now = 0;
    for (const e of heard) {
      run(band, Math.max(0, e.at - now));
      now = e.at;
      band.hear(e, AT_HAND);
    }
    const before = loud(run(band, 0.8).subarray(-RATE * 0.3));
    let late = 0;
    band.onGesture = (g) => g.type === "note" && late++;
    band.hush(0.3);
    run(band, 0.5);
    const after = loud(run(band, 0.4));
    band.hush(0.3);
    expect([id, late]).toEqual([id, 0]);
    expect([id, after < before / 20]).toEqual([id, true]);
    // And the next reply is heard, even one that starts on the very same block.
    band.hear({ ...heard[0]!, at: 0, stream: "next" } as never, AT_HAND);
    band.hear({ ...heard[1]!, at: 0, stream: "next" } as never, AT_HAND);
    expect(loud(run(band, 2))).toBeGreaterThan(before / 20);
  }
});

test("a direction only ever plays its own notes", () => {
  const played: Record<string, number[]> = { a: [], b: [] };
  const fake = (id: "a" | "b", midi: number) => ({
    ...direction("v1"),
    id,
    compose: () => ({
      hear: (e: { type: string; stream: string; at: number }) => (e.type === "stroke" ? [{ type: "note", stream: e.stream, at: e.at + 0.02, midi, vel: 0.5, hold: Infinity, role: "lead", pan: 0, near: 1, cause: e.at }] : []),
      tick: () => [],
    }),
    build: () => ({ play: (g: { midi: number }) => played[id]!.push(g.midi), render: () => {}, silent: true }),
  });
  const band = new Band(RATE);
  band.use(fake("a", 60) as never, new Map(), 1);
  const say = { type: "stroke", stream: "s", at: 0, chars: 4 };
  band.hear(say as never, AT_HAND);
  band.use(fake("b", 72) as never, new Map(), 1);
  band.hear(say as never, AT_HAND);
  run(band, 0.1);
  expect(played).toEqual({ a: [60], b: [72] });
});
