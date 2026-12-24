import { Window } from "happy-dom";
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Host, type Kind } from "../bench/chrome";
import type { Gesture, Scene } from "../src/core/types";

/**
 * The built scripts, talking to each other the way they do in Chrome, with the
 * real audio-thread code on a clock we turn by hand. What's pretend: the
 * browser, the page, and what the notes sound like.
 */
const code: Record<string, string> = {};
beforeAll(async () => {
  const built = await Bun.build({
    entrypoints: ["src/extension/background.ts", "src/extension/player.ts", "src/stage/worklet.ts", "test/page-entry.ts"],
    target: "browser",
    format: "iife",
    naming: "[name].js",
  });
  for (const o of built.outputs) code[o.path.replace(/^.*\//, "").replace(".js", "")] = await o.text();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const run = (name: string, scope: Record<string, unknown>): void => {
  new Function(...Object.keys(scope), code[name]!)(...Object.values(scope));
};

function world() {
  const host = new Host();
  const sent: unknown[] = [];
  host.spy = (m) => sent.push(m);
  const gestures: Gesture[] = [];
  const scenes = new Map<string, Scene>();
  let loudest = 0;
  let volume = 0;
  let audio: ReturnType<typeof setInterval> | undefined;
  const wins: Window[] = [];

  /** Enough of Web Audio to stand the real worklet up in. */
  class Ctx {
    state = "running";
    sampleRate = 48000;
    currentTime = 0;
    destination = {};
    make: (new () => any) | null = null;
    audioWorklet = {
      addModule: async () => {
        const ctx = this;
        class Base {
          port = pair.inside;
        }
        const g = { AudioWorkletProcessor: Base, registerProcessor: (_: string, c: any) => (ctx.make = c) };
        // `currentTime` is a live global in there, so it has to be a live one here.
        new Function("g", "scope", `with (scope) { ${code.worklet!.replace('"use strict"', "")} }`)(g, new Proxy(g, {
          has: (t, k) => k in t || k === "currentTime" || k === "sampleRate",
          get: (t, k) => (k === "currentTime" ? ctx.currentTime : k === "sampleRate" ? 48000 : (t as any)[k]),
        }));
      },
    };
    resume = async () => void (this.state = "running");
    suspend = async () => void (this.state = "suspended");
    decodeAudioData = async () => {
      const ch = Float32Array.from({ length: 4800 }, (_, i) => 0.3 * Math.sin(i * 0.06) * Math.exp(-i / 1500));
      return { numberOfChannels: 1, getChannelData: () => ch };
    };
  }
  const pair: any = (() => {
    const inside: any = { onmessage: null, postMessage: (m: any) => {
      if (m.t === "gestures") gestures.push(...m.list);
      if (m.t === "trouble") throw new Error(m.what);
      setTimeout(() => outside.onmessage?.({ data: structuredClone(m) }), 0);
    } };
    const outside: any = { onmessage: null, postMessage: (m: any) => {
      if (m.t === "volume") volume = m.to;
      if (m.t === "hear") scenes.set(m.event.stream, m.scene);
      const c = structuredClone(m);
      setTimeout(() => inside.onmessage?.({ data: c }), 0);
    } };
    return { inside, outside };
  })();
  class Node_ {
    port = pair.outside;
    constructor(ctx: Ctx) {
      const p = new ctx.make!();
      const l = new Float32Array(128);
      const r = new Float32Array(128);
      let last = performance.now();
      audio = setInterval(() => {
        const now = performance.now();
        for (; last < now; last += (128 / 48000) * 1000) {
          if (ctx.state !== "running") continue;
          p.process([], [[l, r]]);
          ctx.currentTime += 128 / 48000;
          for (const x of l) loudest = Math.max(loudest, Math.abs(x));
        }
      }, 5);
    }
    connect() {}
    disconnect() {}
  }

  const start = (kind: Kind, name: string, tab?: number, url = "https://claude.ai/chat/1"): Window => {
    const w = new Window({ url });
    wins.push(w);
    const d = w.document;
    Object.defineProperty(d, "visibilityState", { get: () => (host.front === tab ? "visible" : "hidden") });
    (d as any).hasFocus = () => host.front === tab;
    run(name, {
      chrome: host.make(kind, tab), window: w, document: d, location: w.location, MutationObserver: w.MutationObserver, Element: w.Element,
      AudioContext: Ctx, AudioWorkletNode: Node_,
      fetch: async (u: string) => ({
        json: async () => (u.endsWith("pack.json") ? { zones: [48, 60, 72, 84].map((root) => ({ file: `${root}.ogg`, root, vel: 0.8, level: -20 })) } : null),
        arrayBuffer: async () => new ArrayBuffer(8),
      }),
    });
    return w;
  };
  host.openPlayer = async () => {
    start("player", "player");
    await wait(5);
  };
  start("background", "background");
  return {
    host, sent, gestures, scenes, start,
    notes: () => gestures.filter((g) => g.type === "note"),
    loudest: () => loudest,
    volume: () => volume,
    reset: () => ((loudest = 0), (gestures.length = 0)),
    end: async () => {
      clearInterval(audio);
      await Promise.all(wins.map((w) => w.happyDOM.close()));
    },
  };
}

let w: ReturnType<typeof world>;
afterEach(() => w.end());

/** Writes into a claude.ai-shaped page, a word every 40 ms. */
async function write(win: Window, text: string, close = true): Promise<void> {
  const d = win.document;
  const m = d.createElement("div");
  m.setAttribute("data-is-streaming", "true");
  const p = d.createElement("p");
  m.append(p);
  d.body.append(m);
  for (const word of text.split(/(?<= )/)) {
    p.append(word);
    await wait(40);
  }
  if (close) m.setAttribute("data-is-streaming", "false");
}
const SECRET = "Marigold told nobody about the lighthouse, because the lighthouse had begged her not to. Would you? ";

describe("the extension, put together", () => {
  test("a reply becomes notes, and not one word of it leaves the tab", async () => {
    w = world();
    w.host.front = 1;
    await write(w.start("content", "page-entry", 1), SECRET + SECRET);
    await wait(500);
    expect(w.notes().length).toBeGreaterThan(8);
    expect(w.loudest()).toBeGreaterThan(0.001);
    const said = JSON.stringify(w.sent).toLowerCase();
    for (const word of SECRET.toLowerCase().match(/[a-z]{4,}/g)!) expect(said).not.toContain(word);
    // The kept copy too.
    expect(JSON.stringify(w.host.store).toLowerCase()).not.toContain("lighthouse");
    expect((w.host.store.session.kept as any).events.at(-1)).toMatchObject({ type: "end", how: "done", asked: true });
  });

  test("a call starts and it stops; the call ends and it waits, then comes back in", async () => {
    w = world();
    w.host.front = 1;
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(16));
    await wait(1200);
    expect(w.notes().length).toBeGreaterThan(3);
    w.host.tabs.set(9, { audible: true, muted: false });
    w.host.onUpdated.tell(9, { audible: true });
    await wait(700);
    w.reset();
    await wait(600);
    expect(w.notes()).toEqual([]);
    w.host.tabs.set(9, { audible: false, muted: false });
    w.host.onUpdated.tell(9, { audible: false });
    await wait(1000);
    expect(w.notes()).toEqual([]);
    await wait(5000);
    expect(w.notes().length).toBeGreaterThan(0);
    await writing;
  }, 20000);

  test("the shortcut means now", async () => {
    w = world();
    w.host.front = 1;
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(2));
    await wait(900);
    w.host.onCommand.tell("toggle");
    await wait(300);
    w.reset();
    await wait(400);
    expect(w.notes()).toEqual([]);
    expect(w.volume()).toBe(0);
    expect(w.host.badge).toBe("off");
    await writing;
  });

  test("off means it doesn't even open", async () => {
    w = world();
    w.host.front = 1;
    w.host.store.local.on = false;
    await write(w.start("content", "page-entry", 1), SECRET);
    expect([...w.host.contexts].some((c) => c.kind === "player")).toBe(false);
  });

  test("a tab closed mid-sentence doesn't leave the player waiting", async () => {
    w = world();
    w.host.front = 1;
    await write(w.start("content", "page-entry", 1), SECRET, false);
    w.host.drop("content", 1);
    await wait(300);
    expect((w.host.store.session.kept as any).events.at(-1)).toMatchObject({ type: "end", how: "lost" });
  });

  test("two tabs, one player, one piece", async () => {
    w = world();
    w.host.front = 1;
    await Promise.all([write(w.start("content", "page-entry", 1), SECRET), write(w.start("content", "page-entry", 2), SECRET)]);
    await wait(200);
    expect([...w.host.contexts].filter((c) => c.kind === "player")).toHaveLength(1);
    expect(new Set(w.notes().map((n) => n.stream)).size).toBe(2);
    const [a = 0, b = 0] = [...w.scenes.values()].map((x) => x.near);
    expect(Math.abs(a - b)).toBeGreaterThan(0.5);
  });
});
