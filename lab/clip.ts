/**
 * Ten seconds of the page, playing its reply. The picture is what a headless
 * chrome draws while it happens; the sound is rendered afterwards from the
 * notes the page's own engine wrote, at the moments it wrote them for.
 *
 *   bun run site --serve
 *   CHROME=/path/to/a/headless/chrome bun lab/clip.ts assets/clip.mp4 [--from 9.5] [--seconds 11] [--size 1100x700] [--scale 1.6] [--dark]
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Gesture } from "../src/core/types";
import { orchestra } from "../src/directions/orchestra";
import { render } from "../src/stage/perform";
import { loadPacks } from "./packs";
import { wav } from "./wav";

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: { from: { type: "string", default: "9.5" }, seconds: { type: "string", default: "11" }, size: { type: "string", default: "1100x700" }, scale: { type: "string", default: "1.6" }, at: { type: "string", default: "http://localhost:4500" }, dark: { type: "boolean", default: false } },
});
const out = positionals[0] ?? ".out/clip.mp4";
const [w, h] = o.size!.split("x").map(Number) as [number, number];
const [from, seconds, scale] = [Number(o.from), Number(o.seconds), Number(o.scale)];
const FPS = 60;
if (!process.env.CHROME) throw new Error("say where a chromium is: CHROME=…");

const dir = await mkdtemp(join(tmpdir(), "clip-"));
const browser = Bun.spawn(
  [process.env.CHROME, "--use-angle=metal", "--enable-gpu", "--remote-debugging-port=0", `--user-data-dir=${dir}/profile`, "--mute-audio", "--hide-scrollbars", "--no-first-run", "about:blank"],
  { stderr: "pipe", stdout: "ignore" },
);
try {
  const reader = browser.stderr.getReader();
  let said = "";
  while (!/ws:\/\/\S+/.test(said)) said += new TextDecoder().decode((await reader.read()).value);
  void (async () => { while (!(await reader.read()).done); })();
  const port = new URL(/ws:\/\/\S+/.exec(said)![0]).port;
  const tab = ((await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[]).find((t) => t.type === "page")!;
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map<number, (v: any) => void>();
  const shots: { at: number; jpeg: Uint8Array }[] = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    waiting.get(m.id)?.(m.result ?? m.error);
    waiting.delete(m.id);
    if (m.method === "Runtime.exceptionThrown") console.error(m.params.exceptionDetails.exception?.description);
    if (m.method === "Page.screencastFrame") {
      shots.push({ at: m.params.metadata.timestamp, jpeg: Buffer.from(m.params.data, "base64") });
      void ask("Page.screencastFrameAck", { sessionId: m.params.sessionId });
    }
  };
  const ask = (method: string, params: object = {}): Promise<any> => new Promise((r) => (waiting.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
  const run = async (expression: string): Promise<any> => (await ask("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result?.value;

  await ask("Page.enable");
  await ask("Runtime.enable");
  await ask("Emulation.setDeviceMetricsOverride", { width: Math.round(w * scale), height: Math.round(h * scale), deviceScaleFactor: 1, mobile: false });
  await ask("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: o.dark ? "dark" : "light" }] });
  await ask("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const Node = AudioWorkletNode;
      window.wrote = [];
      window.AudioWorkletNode = class extends Node {
        constructor(...a) { super(...a); window.clock = a[0]; this.port.addEventListener("message", (e) => wrote.push(e.data)); }
      };
    })()`,
  });
  await ask("Page.navigate", { url: o.at });
  await Bun.sleep(900);
  // Films come out at css pixels, so the page is made bigger instead.
  await run(`document.documentElement.style.zoom = ${scale}`);
  await run(`document.querySelector("#play").focus({ focusVisible: false })`);
  await Bun.sleep(1200);
  await run(`document.querySelector("#play").click()`);
  for (let i = 0; i < 100 && !(await run("wrote.some((m) => JSON.stringify(m).includes('\"cause\"'))")); i++) await Bun.sleep(50);
  // When the sound's clock read nought, in the picture's time.
  const zero = (await run(`(async () => { const all = []; for (let i = 0; i < 20; i++) { all.push(Date.now() / 1000 - clock.currentTime); await new Promise((r) => setTimeout(r, 23)); } return all.sort((a, b) => a - b)[10]; })()`)) as number;
  const wrote = async (): Promise<Gesture[]> => (JSON.parse(await run("JSON.stringify(wrote)")) as unknown[]).flatMap(function dig(m: any): Gesture[] { return Array.isArray(m) ? m.flatMap(dig) : m && typeof m === "object" ? ("cause" in m && "at" in m ? [m] : Object.values(m).flatMap(dig)) : []; });
  const start = Math.min(...(await wrote()).map((g) => g.at));
  const wait = zero + start + from - Date.now() / 1000;
  await Bun.sleep(Math.max(0, wait - 1) * 1000);
  await ask("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: 4000, maxHeight: 4000, everyNthFrame: 1 });
  await Bun.sleep((seconds + 1.6) * 1000);
  await ask("Page.stopScreencast");
  const gestures = (await wrote()).map((g) => ({ ...g, at: g.at - start, cause: g.cause - start, ...(g.type === "note" && (g.hold as number | null) === null ? { hold: Infinity } : {}) })) as Gesture[];
  gestures.sort((a, b) => a.at - b.at);

  // From the first note, so whatever is already ringing when the clip opens is ringing.
  const all = render(orchestra.build(48000, await loadPacks(orchestra.packs), 1), gestures, { rate: 48000, from: 0, seconds: from + seconds, volume: 1.5 });
  const [l, r] = [all.l, all.r].map((c) => c.slice(Math.round(from * 48000))) as [Float32Array, Float32Array];
  for (const [secs, at] of [[0.25, (i: number) => i], [0.9, (i: number) => l.length - 1 - i]] as const) for (let i = 0; i < secs * 48000; i++) for (const c of [l, r]) c[at(i)]! *= i / (secs * 48000);
  await Bun.write(`${dir}/sound.wav`, wav(l, r, 48000));

  const enc = Bun.spawn(
    ["ffmpeg", "-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "-", "-i", `${dir}/sound.wav`, "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2:in_range=pc:out_range=tv,format=yuv420p",
      "-c:v", "libx264", "-threads", "4", "-preset", "medium", "-crf", "20", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", "-shortest", out],
    { stdin: "pipe", stdout: "inherit", stderr: "inherit" },
  );
  const opens = zero + start + from;
  let k = 0;
  let used = new Set<number>();
  for (let f = 0; f < seconds * FPS; f++) {
    while (k + 1 < shots.length && shots[k + 1]!.at <= opens + f / FPS) k++;
    used.add(k);
    enc.stdin.write(shots[k]!.jpeg);
    if (f % FPS === 0) await enc.stdin.flush();
  }
  await enc.stdin.end();
  if ((await enc.exited) !== 0) throw new Error("ffmpeg");
  let peak = 0;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]!), Math.abs(r[i]!));
  console.log(`${out}: ${used.size} pictures over ${seconds} s, ${gestures.filter((g) => g.type === "note" && g.at > from && g.at < from + seconds).length} notes, peak ${(20 * Math.log10(peak)).toFixed(1)} dB`);
} finally {
  browser.kill();
  await browser.exited;
  await rm(dir, { recursive: true, force: true });
}
