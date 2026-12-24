import { Window } from "happy-dom";
import { jest } from "bun:test";
import { Host, type Kind } from "../bench/chrome";
import type { Gesture, Scene } from "../src/core/types";

/**
 * The built scripts, talking to each other the way they do in Chrome, with the
 * real audio-thread code on a clock we turn by hand. What's pretend: the
 * browser, the page, and what the notes sound like.
 */
const code: Record<string, string> = {};
const popupHtml = await Bun.file("src/popup/popup.html").text();
/** Build the scripts once per file. */
export async function build(): Promise<void> {
  const built = await Bun.build({
    entrypoints: ["src/extension/background.ts", "src/extension/player.ts", "src/stage/worklet.ts", "src/popup/popup.ts", "test/page-entry.ts"],
    target: "browser",
    format: "iife",
    naming: "[name].js",
  });
  for (const o of built.outputs) code[o.path.replace(/^.*\//, "").replace(".js", "")] = await o.text();
}

/** Our clock. Half a minute of nothing takes no time, and a busy Mac can't fail a test. */
export async function wait(ms: number): Promise<void> {
  const step = ms > 3000 ? 20 : 5;
  for (let t = 0; t < ms; t += step) {
    jest.advanceTimersByTime(step);
    for (let i = 0; i < 12; i++) await Promise.resolve();
  }
}
const run = (name: string, scope: Record<string, unknown>): void => {
  new Function(...Object.keys(scope), code[name]!)(...Object.values(scope));
};

export function world() {
  const host = new Host();
  const sent: unknown[] = [];
  host.spy = (m) => sent.push(m);
  const gestures: Gesture[] = [];
  const scenes = new Map<string, Scene>();
  let loudest = 0;
  let volume = 0;
  let audio: ReturnType<typeof setInterval> | undefined;
  const wins: Window[] = [];
  /** Files someone was handed. */
  const files: { name: string; blob: Blob }[] = [];
  /** Pages being watched, right now. */
  const watching = new Set<number>();
  const seeds: number[] = [];
  const opts = { blocked: false };

  /** Enough of Web Audio to stand the real worklet up in. */
  class Ctx {
    state = opts.blocked ? "suspended" : "running";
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
    resume = async () => {
      if (!opts.blocked) this.state = "running";
    };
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
      if (m.t === "use") seeds.push(m.seed);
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
    if (kind === "popup") {
      d.write(popupHtml.replace(/<(script|link)[^>]*>(<\/script>)?/g, ""));
      const pen: any = new Proxy({}, { get: (_, k) => (k === "createRadialGradient" || k === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
      (w as any).HTMLCanvasElement.prototype.getContext = () => pen;
    }
    class Observer extends (w.MutationObserver as any) {
      observe(...a: unknown[]) {
        watching.add(tab ?? -1);
        super.observe(...a);
      }
      disconnect() {
        watching.delete(tab ?? -1);
        super.disconnect();
      }
    }
    run(name, {
      chrome: host.make(kind, tab), window: w, document: d, location: w.location, MutationObserver: Observer, Element: w.Element,
      matchMedia: () => ({ matches: false, addEventListener() {} }), requestAnimationFrame: () => 1, devicePixelRatio: 2,
      AudioContext: Ctx, AudioWorkletNode: Node_, OfflineAudioContext: Ctx,
      URL: { createObjectURL: (blob: Blob) => (files.push({ name: "", blob }), "#file") },
      fetch: async (u: string) => ({
        json: async () => (u.endsWith("pack.json") ? { zones: [48, 60, 72, 84].map((root) => ({ file: `${root}.ogg`, root, vel: 0.8, level: -20 })) } : null),
        arrayBuffer: async () => new ArrayBuffer(8),
      }),
    });
    return w;
  };
  host.openPlayer = async () => {
    start("player", "player");
    await Promise.resolve();
  };
  host.openBackground = () => void start("background", "background");
  start("background", "background");
  return {
    host, sent, gestures, scenes, start, watching, seeds, opts, files,
    /** What Chrome does after half a minute without a sound. */
    closePlayer: () => {
      clearInterval(audio);
      host.drop("player");
    },
    sleep: () => host.drop("background"),
    players: () => [...host.contexts].filter((c) => c.kind === "player").length,
    kept: () => host.store.session.kept as { from: string; events: any[] } | null | undefined,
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

/** Writes into a claude.ai-shaped page, a word every 40 ms. */
export async function write(win: Window, text: string, close = true): Promise<void> {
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
export const SECRET = "Marigold told nobody about the lighthouse, because the lighthouse had begged her not to. Would you? ";

