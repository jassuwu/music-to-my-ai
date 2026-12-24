import { afterAll, beforeAll, beforeEach, expect, jest, test } from "bun:test";
import { Window } from "happy-dom";
import REPLY from "../site/reply.md" with { type: "text" };
import { blocks } from "../site/paper";
import { chunks, clip, MOST } from "../site/chunks";
import type { Gesture, ReplyEvent } from "../src/core/types";
import { rng } from "../src/music/rng";

/** The page itself, with a pretend speaker and a clock turned by hand. */
const win = new Window({ url: "http://localhost/", settings: { disableJavaScriptFileLoading: true, disableCSSFileLoading: true } });
win.document.write((await Bun.file("site/index.html").text()).replace(/<script.*<\/script>/, ""));
const $ = <T extends Element>(id: string): T => win.document.getElementById(id) as unknown as T;

const asked: string[] = [];
const events: ReplyEvent[] = [];
let contexts: Ctx[] = [];
let broken = false;
let slow = 0;
let tell: (g: Gesture[]) => void = () => {};

class Ctx {
  state = "running";
  sampleRate = 48000;
  destination = {};
  private readonly from = Date.now();
  audioWorklet = { addModule: async () => void (broken && (await Promise.reject(new Error("offline")))) };
  constructor() {
    contexts.push(this);
  }
  get currentTime(): number {
    return (Date.now() - this.from) / 1000;
  }
  resume = async (): Promise<void> => {};
  suspend = async (): Promise<void> => {};
  decodeAudioData = async () => ({ numberOfChannels: 1, getChannelData: () => new Float32Array(8) });
}
class WorkletNode {
  port = {
    onmessage: null as ((e: unknown) => void) | null,
    postMessage: (m: { t: string; event: ReplyEvent }): void => void (m.t === "hear" && events.push(m.event)),
  };
  constructor() {
    tell = (list) => this.port.onmessage?.({ data: { t: "gestures", list } });
  }
  connect(): void {}
}

const pretend: Record<string, unknown> = {
  window: win, document: win.document, navigator: win.navigator,
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: (f: () => void) => setTimeout(f, 16),
  AudioContext: Ctx, AudioWorkletNode: WorkletNode,
  fetch: async (url: string) => {
    asked.push(url);
    if (slow) await new Promise((r) => setTimeout(r, slow));
    return { json: async () => ({ zones: [{ file: "60.mp3", root: 60, vel: 1, level: -20 }] }), arrayBuffer: async () => new ArrayBuffer(8) };
  },
};
pretend.Option = function (text: string, value: string) {
  return Object.assign(win.document.createElement("option"), { textContent: text, value });
};
const real = Object.fromEntries(Object.keys(pretend).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));

async function wait(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 20) {
    jest.advanceTimersByTime(20);
    for (let i = 0; i < 12; i++) await Promise.resolve();
  }
}
const said = (): string => $("play").textContent!.trim();
const press = (): void => $<HTMLButtonElement>("play").click();
const strokes = (): number => events.filter((e) => e.type === "stroke").length;
/** What someone would read, one line for each line on the page. */
const read = (): string =>
  [...$("out").children].flatMap((el) => (/^[UO]L$/.test(el.tagName) ? [...el.children] : [el])).map((el) => el.textContent).join("\n");
const plain = (md: string): string => blocks(md).map((b) => b.lines.join("\n")).join("\n");
function paste(text: string): void {
  $<HTMLTextAreaElement>("field").value = text;
  $("field").dispatchEvent(new win.Event("input") as unknown as Event);
  $("field").dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as unknown as Event);
}

beforeAll(async () => {
  jest.useFakeTimers();
  for (const [k, value] of Object.entries(pretend)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  await import("../site/demo");
});
afterAll(() => {
  jest.useRealTimers();
  for (const [k, d] of Object.entries(real)) d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as Record<string, unknown>)[k];
});
beforeEach(() => {
  events.length = 0;
});

test("nothing is fetched and no speaker is opened before someone's about to press", async () => {
  await wait(1000);
  expect(asked).toEqual([]);
  expect(contexts).toHaveLength(0);
  $("play").dispatchEvent(new win.Event("pointerenter") as unknown as Event);
  await wait(40);
  expect(asked).toContain("worklet.js");
  expect(asked.some((u) => u.startsWith("packs/"))).toBe(true);
  expect(contexts).toHaveLength(0);
});

test("a press that can't load says so, and the next one can", async () => {
  broken = true;
  press();
  await wait(100);
  expect(said()).toBe("didn't load, try again");
  broken = false;
});

test("a slow load says it's loading, and pressing again calls it off", async () => {
  slow = 1000;
  press();
  await wait(200);
  expect(said()).not.toBe("loading…");
  await wait(200);
  expect(said()).toBe("loading…");
  press();
  await wait(3000);
  expect(said()).toBe("play a reply");
  expect(events).toHaveLength(0);
  slow = 0;
});

test("the reply on the page is the reply, and the band hears it as it lands", async () => {
  press();
  await wait(5000);
  expect(said()).toBe("stop");
  const [chars, heard] = [read().length, strokes()];
  expect(chars).toBeGreaterThan(80);
  expect(chars).toBeLessThan(260);
  expect(heard).toBeGreaterThan(15);
  await wait(23_000);
  expect(said()).toBe("stop"); // 30 seconds at the least
  await wait(10_000);
  expect(said()).toBe("play it again");
  expect(read()).toBe(plain(REPLY));
  expect([...$("out").children].map((e) => e.localName)).toEqual(["p", "p", "h2", "p", "ul", "p", "pre", "p"]);
  expect(events[0]!.type).toBe("begin");
  expect(events.at(-1)).toMatchObject({ type: "end", how: "done" });
  expect($("status").textContent).toBe("finished");
});

test("stop stops the text and tells the band", async () => {
  press();
  await wait(3000);
  press();
  const before = read();
  expect(before.length).toBeGreaterThan(20);
  expect(events.at(-1)).toMatchObject({ type: "end", how: "stopped" });
  const heard = events.length;
  await wait(3000);
  expect(read()).toBe(before);
  expect(events).toHaveLength(heard);
  expect(said()).toBe("play it again");
});

test("a pasted text keeps its lines, and play it again plays that one", async () => {
  const text = "dear all,\r\n  the boiler is **broken**.\r\nit bangs\r\n\r\n1. don't\r\n2. touch it\r\n\r\n42";
  const lines = "dear all,\n  the boiler is broken.\nit bangs\ndon't\ntouch it\n42";
  paste(text);
  expect($<HTMLTextAreaElement>("field").value).toBe("");
  await wait(8000);
  expect(said()).toBe("play it again");
  expect(read()).toBe(lines);
  expect($<HTMLElement>("asked").hidden).toBe(true);
  // A last line that might have been the start of a list is still played.
  expect(events.filter((e) => e.type === "stroke").reduce((n, e) => n + (e.type === "stroke" ? e.chars : 0), 0)).toBeGreaterThan(60);
  press();
  await wait(8000);
  expect(read()).toBe(lines);
});

test("when a phone takes the sound away the text waits, then carries on, and doesn't wait for ever", async () => {
  const ctx = contexts.at(-1)!;
  press();
  await wait(1000);
  ctx.state = "interrupted";
  await wait(100);
  const held = read();
  await wait(800);
  expect(read()).toBe(held);
  ctx.state = "running";
  await wait(500);
  expect(read().length).toBeGreaterThan(held.length);
  ctx.state = "interrupted";
  await wait(3000);
  expect(said()).toBe("play it again");
  ctx.state = "running";
});

test("a section lights while it sounds, and only then", async () => {
  const words = (): string[] => [...$("players").querySelectorAll(".on")].map((e) => e.textContent!);
  const note = { type: "note", stream: "x", midi: 60, vel: 1, role: "lead", pan: 0, near: 1, cause: 0 } as const;
  const now = contexts.at(-1)!.currentTime;
  tell([
    { ...note, at: now, hold: 1, who: "celli" },
    { ...note, at: now + 0.5, hold: 0, who: "timpani" },
    { ...note, at: now, hold: Infinity, who: "horn" },
    { ...note, at: now, hold: 1, who: "cymbal" },
    { ...note, at: now, hold: 1 },
  ]);
  await wait(100);
  expect(words()).toEqual(["strings", "brass"]);
  await wait(500);
  expect(words()).toEqual(["strings", "brass", "timpani"]);
  tell([{ type: "damp", stream: "x", at: now + 0.7, over: 0.1, cause: 0 }]);
  await wait(500);
  expect(words()).toEqual([]);
});

test("pieces add up to the text, whatever it's written in, and a huge one is cut at a word", () => {
  for (const text of [REPLY, "日本語のとても長い文章がここに続きます。次の文。", "a 👩‍👩‍👧‍👦 b\n\n  c  \n", "x".repeat(300)]) {
    const all = chunks(text, rng(3));
    expect(all.join("")).toBe(text);
    expect(Math.max(...all.map((c) => c.length))).toBeLessThan(40);
  }
  const cut = clip("some words ".repeat(2000));
  expect(cut.length).toBeLessThanOrEqual(MOST + 1);
  expect(cut).toMatch(/ (some|words)…$/);
});
