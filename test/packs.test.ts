import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unfold } from "../lab/replay";
import { recording } from "../lab/streams";
import { copyPacks, packIds } from "../scripts/packs";
import type { Pack } from "../src/core/types";
import { DIRECTIONS } from "../src/directions";
import { Master } from "../src/dsp/master";
import { Band } from "../src/stage/band";
import { fetchPack } from "../src/stage/packs";

/** The lab has a loader of its own. This is the browser's, on the files the site serves. */
const RATE = 48000;
let dir = "";
const packs = new Map<string, Pack>();
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "packs-"));
  await copyPacks(DIRECTIONS, dir);
  // Every recording is the same half second here. What's being asked is whether the numbers beside it add up.
  const note = Float32Array.from({ length: RATE / 2 }, (_, i) => 0.1 * Math.sin(i * 0.03) * Math.exp(-i / 9000));
  const ctx = { sampleRate: RATE, decodeAudioData: async () => ({ numberOfChannels: 1, getChannelData: () => note }) } as unknown as BaseAudioContext;
  for (const id of packIds(DIRECTIONS)) packs.set(id, await fetchPack(id, (path) => `file://${dir}/${path}`, ctx));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

test("one sound after another, the old one among them, and every one of them can be heard", async () => {
  const band = new Band(RATE);
  const { events } = unfold(await recording("which"), 0, "a", 1);
  const l = new Float32Array(128);
  const r = new Float32Array(128);
  const old = DIRECTIONS[DIRECTIONS.length - 1]!;
  let now = 0;
  for (const d of [DIRECTIONS[0]!, old, ...DIRECTIONS]) {
    band.use(d, packs, 1);
    for (const e of events) band.hear({ ...e, at: e.at + now + 0.1 }, { near: 1, tired: 0, voices: 1, seat: 0, hour: 10 });
    let loudest = 0;
    let bad = 0;
    for (let i = 0; i < (4 * RATE) / 128; i++) {
      band.render(l, r, 128);
      for (const x of l) Number.isFinite(x) ? (loudest = Math.max(loudest, Math.abs(x))) : bad++;
    }
    now += 4;
    band.hush(0.2);
    expect([d.id, bad, loudest > 0.01]).toEqual([d.id, 0, true]);
  }
});

test("one bad number is one bad moment, not the rest of the day", () => {
  const m = new Master(RATE);
  m.jump(1);
  const l = new Float32Array(4800).fill(0).map((_, i) => 0.2 * Math.sin(i * 0.05));
  const r = l.slice();
  l[10] = NaN;
  r[11] = Infinity;
  m.render(l, r, 4800);
  expect([...l, ...r].every(Number.isFinite)).toBe(true);
  expect(Math.max(...l.slice(2400))).toBeGreaterThan(0.1);
});
