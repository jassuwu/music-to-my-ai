/**
 * The page, filmed: every frame drawn at its own time, however slow the machine
 * is, and the sound worked out from the same notes. Nothing is captured live.
 * With --still it's one picture, that many seconds in.
 *
 *   CHROME=/path/to/chrome-headless-shell bun lab/clip.ts <out.mp4> [reply] [--sound nylon] [--seed 3] [--seconds 10] [--fps 60] [--size 1920x1080] [--at http://localhost:4500]
 *   CHROME=… bun lab/clip.ts assets/promo.png promo --still 3 --size 1400x560 --scale 1
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Gesture } from "../src/core/types";
import { CHOICES, direction } from "../src/directions";
import { render } from "../src/stage/perform";
import { wav } from "../src/stage/wav";
import { loadPacks } from "./packs";

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    sound: { type: "string", default: CHOICES[0]!.id }, seed: { type: "string", default: "3" }, seconds: { type: "string", default: "10" },
    fps: { type: "string", default: "60" }, size: { type: "string", default: "1920x1080" }, at: { type: "string", default: "http://localhost:4500" },
    scale: { type: "string", default: "1.33334" }, still: { type: "string" },
  },
});
const out = positionals[0] ?? ".out/clip.mp4";
const reply = positionals[1] ?? "hello";
const [w, h] = o.size!.split("x").map(Number) as [number, number];
const [fps, seconds, scale] = [Number(o.fps), Number(o.seconds), Number(o.scale)];
const chrome = process.env.CHROME;
if (!chrome) throw new Error("say where a chromium is: CHROME=…");

const dir = await mkdtemp(join(tmpdir(), "clip-"));
const browser = Bun.spawn(
  [chrome, "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--remote-debugging-port=0", `--user-data-dir=${dir}/profile`, "--mute-audio", "--hide-scrollbars", "about:blank"],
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
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    waiting.get(m.id)?.(m.result ?? m.error);
    waiting.delete(m.id);
    if (m.method === "Runtime.exceptionThrown") console.error(m.params.exceptionDetails.exception?.description);
  };
  const ask = (method: string, params: object = {}): Promise<any> => new Promise((r) => (waiting.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
  const run = async (expression: string): Promise<any> => (await ask("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;

  await ask("Page.enable");
  await ask("Runtime.enable");
  await ask("Emulation.setDeviceMetricsOverride", { width: Math.round(w / scale), height: Math.round(h / scale), deviceScaleFactor: scale, mobile: false });
  // Time only moves when it's told to, and chance is the same every time.
  await ask("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      let t = 1000, calls = [], s = ${Number(o.seed)} * 7919 + 1;
      performance.now = () => t;
      Math.random = () => ((s = (s * 48271) % 2147483647) / 2147483647);
      window.requestAnimationFrame = (f) => calls.push(f);
      window.step = (ms) => { t += ms; const c = calls; calls = []; for (const f of c) f(t); };
      window.heard = [];
    })()`,
  });
  await ask("Page.navigate", { url: `${o.at}/?clip` });
  for (let i = 0; i < 100 && !(await run("!!window.show")); i++) await Bun.sleep(50);
  await run(`(() => {
    // Nothing in a film can be pressed.
    for (const what of [".desk", ".top a"]) document.querySelector(what).style.display = "none";
    ${o.still ? 'document.querySelector(".top p").style.display = "none";' : ""}
    show.stop();
    show.sharp = null;
    show.room = () => [${Math.round((h / scale) * (o.still ? 0.2 : 0.18))}, ${Math.round((w / scale) * 0.08)}, ${Math.round((h / scale) * 0.06)}];
    show.onNote = () => {};
    for (let i = 0; i < 90; i++) step(16.667);
  })()`);
  const starts = (await run(`(async () => {
    const r = (await (await fetch("replies.json")).json()).find((x) => x.id === ${JSON.stringify(reply)});
    const before = performance.now() / 1000;
    show.sound = ${JSON.stringify(o.sound)};
    show.play(r);
    heard = show.due.slice();
    return before;
  })()`)) as number;
  const notes = ((await run("JSON.stringify(heard)")) as string);
  const gestures = (JSON.parse(notes) as Gesture[]).map((g) => ({ ...g, at: g.at - starts, cause: g.cause - starts, ...(g.type === "note" && (g.hold as number | null) === null ? { hold: Infinity } : {}) })) as Gesture[];

  if (o.still) {
    for (let f = 0; f < Number(o.still) * 60; f++) await run("step(16.667)");
    await Bun.write(out, Buffer.from((await ask("Page.captureScreenshot", { format: "png" })).data, "base64"));
    console.log(out);
  } else {
    const d = direction(o.sound!);
    const { l, r } = render(d.build(48000, await loadPacks(d.packs), 1), gestures, { rate: 48000, from: 0, seconds, volume: 3.6 });
    const fade = Math.round(0.8 * 48000);
    for (let i = 0; i < fade; i++) for (const c of [l, r]) c[c.length - 1 - i]! *= i / fade;
    await Bun.write(`${dir}/sound.wav`, wav(l, r, 48000));

    const enc = Bun.spawn(
      ["ffmpeg", "-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(fps), "-i", "-", "-i", `${dir}/sound.wav`, "-vf", `scale=${w}:${h}:flags=lanczos:in_range=pc:out_range=tv,format=yuv420p`,
        "-c:v", "libx264", "-threads", "4", "-preset", "medium", "-crf", "21", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", "-shortest", out],
      { stdin: "pipe", stdout: "inherit", stderr: "inherit" },
    );
    for (let f = 0; f < seconds * fps; f++) {
      await run(`step(${1000 / fps})`);
      const shot = await ask("Page.captureScreenshot", { format: "jpeg", quality: 95, optimizeForSpeed: true });
      enc.stdin.write(Buffer.from(shot.data, "base64"));
      if (f % fps === 0) await enc.stdin.flush();
    }
    await enc.stdin.end();
    if ((await enc.exited) !== 0) throw new Error("ffmpeg");
    console.log(out);
  }
} finally {
  browser.kill();
  await browser.exited;
  await rm(dir, { recursive: true, force: true });
}
