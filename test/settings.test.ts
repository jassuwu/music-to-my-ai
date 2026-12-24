import { expect, test } from "bun:test";
import { fromFirst, settings, tidy } from "../src/extension/settings";
import { soundOf } from "../src/extension/sound";

const read = async (sync: object, local: object = {}): Promise<{ is: Awaited<ReturnType<typeof settings>>; local: Record<string, unknown> }> => {
  const store: Record<string, unknown> = { ...local };
  const area = (all: object): object => ({ get: async () => ({ ...all }), set: async (v: object) => void Object.assign(all, v) });
  (globalThis as any).chrome = { storage: { local: area(store), sync: area(sync) } };
  return { is: await settings(), local: store };
};

test("just installed: the orchestra, not muted, a bit over half way up", async () => {
  expect((await read({})).is).toEqual({ on: true, volume: 0.6, sound: "orchestra", over: false, skip: [] });
});

test("from version one: mute, volume and sites are kept, and its default becomes the orchestra", async () => {
  const { is } = await read({ instrument: "kalimba", volume: 0.25, muted: true, sites: { claude: true, chatgpt: false, grok: false } });
  expect(is).toEqual({ on: false, volume: 0.25, sound: "orchestra", over: false, skip: ["chatgpt", "grok"] });
});

test("a voice somebody chose in version one is still theirs", async () => {
  for (const instrument of ["piano", "acoustic-guitar", "bass", "harp", "sitar"]) expect(soundOf((await read({ instrument })).is)).toBe(instrument);
});

test("version one is read once: what's been set since wins", async () => {
  const sync = { instrument: "harp", muted: true };
  const { local } = await read(sync);
  expect(local).toMatchObject({ moved: true, sound: "harp", on: false });
  expect((await read(sync, { ...local, sound: "orchestra", on: true })).is).toMatchObject({ on: true, sound: "orchestra" });
});

test("a voice that's gone falls back to the orchestra, and one that isn't doesn't", () => {
  for (const sound of ["postcards", "felt", "nylon", "breath", "raga", "v1", "", 7]) expect(soundOf(tidy({ sound }))).toBe("orchestra");
  for (const sound of ["kalimba", "piano"]) expect(soundOf(tidy({ sound }))).toBe(sound);
});

test("nonsense comes out usable", () => {
  expect(tidy({ volume: NaN, on: "yes", skip: ["claude", 3], over: 1 })).toEqual({ on: true, volume: 0.6, sound: "orchestra", over: false, skip: ["claude"] });
  expect(tidy({ volume: 9 }).volume).toBe(1);
  expect(fromFirst({ sites: null, volume: "loud" })).toEqual({ volume: "loud" });
});
