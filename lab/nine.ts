/**
 * Three replies through three engines, for one page of nine clips.
 *
 *   mkdir -p .out/orig .out/r1
 *   git archive origin/main | tar x -C .out/orig
 *   git archive round-one | tar x -C .out/r1 && ln -s "$PWD/node_modules" .out/r1/node_modules
 *   CHROME=<a headless chrome> bun lab/nine.ts
 *
 * The original only runs in a browser, so its own mapping and sampler run in
 * one, into an offline context. Same text, same timing, same clock for all
 * three. Writes .out/nine/.
 */
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { AT_HAND, type Gesture, type Player } from "../src/core/types";
import { orchestra } from "../src/directions/orchestra";
import { render, score } from "../src/stage/perform";
import { integrated, loudness } from "./balance";
import { loadPacks } from "./packs";
import { clashes, held } from "./score";
import { recording, unfold, type Recording } from "./streams";
import { wav } from "./wav";

const RATE = 48000;
const OUT = ".out/nine";
const TAIL = 7;
const LEVEL = -19;
const REPLIES = [
  { id: "egg", site: "slow", name: "short" },
  { id: "long", site: "steady", name: "long" },
  { id: "refactor", site: "steady", name: "full of code" },
];
const ENGINES = [
  { id: "original", name: "the original", what: "kalimba, which is what it opens with" },
  { id: "round-one", name: "round one", what: "postcards, which was the one it opened with" },
  { id: "orchestra", name: "the orchestra", what: "new" },
];

type Sound = { l: Float32Array; r: Float32Array };

/** What the original's page watcher would have said: one chunk for everything that landed at once. */
function chunks(rec: Recording): { at: number; text: string; isCode: boolean }[] {
  const out: { at: number; text: string; isCode: boolean }[] = [];
  for (const a of unfold(rec, 0.5).arrivals) {
    const last = out[out.length - 1];
    const code = a.place === "code";
    if (last && last.at === a.at) {
      last.text += a.text;
      last.isCode ||= code;
    } else out.push({ at: a.at, text: a.text, isCode: code });
  }
  return out;
}

async function original(recs: Recording[]): Promise<Sound[]> {
  const page = join(OUT, "page");
  await mkdir(page, { recursive: true });
  const src = join(process.cwd(), ".out/orig/src");
  await Bun.write(join(page, "in.ts"), `
import { Sampler } from "${src}/core/sampler";
import { Engine } from "${src}/core/engine";
import { getInstrument, DEFAULT_INSTRUMENT_ID } from "${src}/instruments";
(globalThis as any).chrome = { runtime: { getURL: (p: string) => "/" + p } };
(globalThis as any).play = async (chunks: any[], end: number, seconds: number) => {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * ${RATE}), ${RATE});
  const master = ctx.createGain();
  master.gain.value = 0.6;
  master.connect(ctx.destination);
  const sampler = new Sampler(ctx as any, master);
  const inst = getInstrument(DEFAULT_INSTRUMENT_ID);
  await sampler.load(inst);
  const clock = { currentTime: 0 };
  const engine = new Engine(clock as any, sampler, inst, master);
  for (const c of chunks) {
    clock.currentTime = c.at;
    engine.onChunk({ ...c, chars: c.text.length, endsSentence: /[.!?]["')\\s]*$/.test(c.text) });
    (engine as any).drain();
  }
  clock.currentTime = end;
  engine.onStreamEnd();
  clock.currentTime = end + 1;
  (engine as any).drain();
  const b = await ctx.startRendering();
  const all = new Float32Array(b.length * 2);
  all.set(b.getChannelData(0));
  all.set(b.getChannelData(1), b.length);
  await fetch("/done", { method: "POST", body: all });
};`);
  const built = await Bun.build({ entrypoints: [join(page, "in.ts")], target: "browser", format: "iife" });
  const js = await built.outputs[0]!.text();
  const heard: Sound[] = [];
  let arrived: (() => void) | undefined;
  const server = Bun.serve({
    port: 0,
    maxRequestBodySize: 1 << 28,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/done") {
        const all = new Float32Array(await req.arrayBuffer());
        heard.push({ l: all.slice(0, all.length / 2), r: all.slice(all.length / 2) });
        arrived?.();
        return new Response("ok");
      }
      if (path === "/in.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
      if (path.startsWith("/samples/")) return new Response(Bun.file(join(".out/orig/assets", path)));
      return new Response("<!doctype html><script src=/in.js></script>", { headers: { "content-type": "text/html" } });
    },
  });
  const profile = join(process.cwd(), OUT, "profile");
  const chrome = Bun.spawn([process.env.CHROME!, "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--mute-audio", `http://127.0.0.1:${server.port}/`], { stderr: "pipe", stdout: "ignore" });
  let where = "";
  const rd = chrome.stderr.getReader();
  for (let buf = ""; !where; ) {
    const { value, done } = await rd.read();
    if (done) throw new Error("chrome didn't start");
    buf += new TextDecoder().decode(value);
    where = /ws:\/\/([^/\s]+)/.exec(buf)?.[1] ?? "";
  }
  void (async () => { while (!(await rd.read()).done); })();
  await Bun.sleep(400);
  const tabs = (await (await fetch(`http://${where}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const ws = new WebSocket(tabs.find((t) => t.type === "page")!.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { if (String(m.data).includes("exceptionDetails")) console.error(String(m.data).slice(0, 600)); };
  for (const rec of recs) {
    const landed = new Promise<void>((r) => (arrived = r));
    const say = `play(${JSON.stringify(chunks(rec))}, ${0.5 + rec.end.at}, ${rec.end.at + TAIL})`;
    ws.send(JSON.stringify({ id: heard.length + 1, method: "Runtime.evaluate", params: { expression: say, awaitPromise: true } }));
    await landed;
  }
  ws.close();
  chrome.kill();
  await chrome.exited;
  server.stop(true);
  await rm(profile, { recursive: true, force: true });
  await rm(page, { recursive: true, force: true });
  return heard;
}

function read(bytes: ArrayBuffer): Sound {
  const v = new DataView(bytes);
  let at = 12;
  let float = false;
  let bits = 16;
  for (;;) {
    const id = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
    const size = v.getUint32(at + 4, true);
    if (id === "fmt ") { float = v.getUint16(at + 8, true) === 3; bits = v.getUint16(at + 22, true); }
    if (id === "data") {
      const n = size / (bits / 8) / 2;
      const l = new Float32Array(n), r = new Float32Array(n);
      const get = (i: number): number => {
        const p = at + 8 + (i * bits) / 8;
        if (float) return v.getFloat32(p, true);
        if (bits === 16) return v.getInt16(p, true) / 32768;
        return ((v.getInt8(p + 2) << 16) | v.getUint16(p, true)) / 8388608;
      };
      for (let i = 0; i < n; i++) { l[i] = get(i * 2); r[i] = get(i * 2 + 1); }
      return { l, r };
    }
    at += 8 + size;
  }
}

/** Round one's own code, in its own folder. It never had a "steady" pace, so it's lent this one's. */
async function roundOne(replies: typeof REPLIES): Promise<Sound[]> {
  await Bun.write(".out/r1/lab/replay.ts", (await Bun.file("lab/replay.ts").text()));
  await Promise.all(replies.map(async (r) => {
    const p = Bun.spawn(["bun", "lab/render.ts", "postcards", r.id, "--site", r.site, "--out", ".out/nine"], { cwd: ".out/r1", stdout: "ignore", stderr: "inherit" });
    if (await p.exited) throw new Error(`round one couldn't play ${r.id}`);
  }));
  return Promise.all(replies.map(async (r) => read(await Bun.file(`.out/r1/.out/nine/postcards-${r.id}.wav`).arrayBuffer())));
}

const SECTIONS: [string, Player[]][] = [
  ["strings", ["violins", "violas", "celli", "basses"]],
  ["winds", ["flute", "oboe", "clarinet", "bassoon"]],
  ["harp", ["harp"]],
  ["brass", ["horn", "trumpet", "trombone", "tuba"]],
  ["timpani and cymbal", ["timpani", "cymbal", "glock"]],
];

/** Who's playing and what's landing, a tenth of a second at a time, as stretches. */
function chart(rec: Recording, gestures: readonly Gesture[], seconds: number): { rows: [string, [number, number][]][]; places: [string, number, number][] } {
  const notes = held(gestures);
  const rows = SECTIONS.map(([name, who]): [string, [number, number][]] => {
    const on = notes.filter((h) => who.includes(h.note.who!)).map((h): [number, number] => [h.from, Math.min(seconds, Math.max(h.to, h.from + 0.25))]).sort((a, b) => a[0] - b[0]);
    const out: [number, number][] = [];
    for (const [a, b] of on) {
      const last = out[out.length - 1];
      if (last && a - last[1] < 0.35) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    }
    return [name, out];
  });
  const places: [string, number, number][] = [];
  for (const a of unfold(rec, 0.5).arrivals) {
    const p = ["heading", "list", "code", "table", "thinking"].includes(a.place) ? a.place : "prose";
    const last = places[places.length - 1];
    if (last && last[0] === p) last[2] = a.at + 0.2;
    else {
      if (last) last[2] = a.at;
      places.push([p, a.at, a.at + 0.2]);
    }
  }
  return { rows, places };
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const recs = await Promise.all(REPLIES.map((r) => recording(r.id, { site: r.site })));
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const packs = await loadPacks(orchestra.packs);
const scores = recs.map((rec) => score(orchestra, unfold(rec, 0.5).events, 1, () => AT_HAND, 9));
const mine = (): Sound[] => recs.map((rec, i) => render(orchestra.build(RATE, packs, 1), scores[i]!, { rate: RATE, from: 0, seconds: rec.end.at + TAIL }));
const [first, second] = await Promise.all([original(recs), roundOne(REPLIES)]);
const all: Sound[][] = [first, second, mine()];

const facts: { seconds: number; lufs: number; peak: number }[][] = [];
for (const [e, sounds] of all.entries()) {
  // One knob for each engine, set so its long reply comes to the same loudness. The other two fall where they fall.
  const knob = Math.pow(10, (LEVEL - integrated(loudness(sounds[1]!.l, sounds[1]!.r))) / 20);
  const peakOf = (s: Sound): number => s.l.reduce((m, x, i) => Math.max(m, Math.abs(x), Math.abs(s.r[i]!)), 0);
  facts.push([]);
  await Promise.all(sounds.map(async (s, i) => {
    const l = s.l.map((x) => x * knob), r = s.r.map((x) => x * knob);
    const id = `${ENGINES[e]!.id}-${REPLIES[i]!.id}`;
    await Bun.write(`${OUT}/${id}.wav`, wav(l, r, RATE));
    const p = Bun.spawn(["ffmpeg", "-loglevel", "error", "-y", "-i", `${OUT}/${id}.wav`, "-c:a", "aac", "-b:a", "160k", `${OUT}/${id}.m4a`]);
    await p.exited;
    await rm(`${OUT}/${id}.wav`);
    facts[e]![i] = { seconds: l.length / RATE, lufs: integrated(loudness(l, r)), peak: 20 * Math.log10(peakOf({ l, r })) };
  }));
}

const COLOURS: Record<string, string> = { heading: "var(--red)", list: "var(--acc)", code: "var(--dim)", thinking: "var(--line)", table: "var(--acc)", prose: "transparent" };
const parts = REPLIES.map((r, i) => {
  const rec = recs[i]!;
  const seconds = rec.end.at + TAIL;
  const { rows, places } = chart(rec, scores[i]!, seconds);
  const bad = clashes(held(scores[i]!));
  const pc = (x: number): string => `${((x / seconds) * 100).toFixed(2)}%`;
  const bar = (a: number, b: number, colour: string, title = ""): string => `<i style="left:${pc(a)};width:${pc(b - a)};background:${colour}"${title ? ` title="${title}"` : ""}></i>`;
  return `
<section>
  <h2>${r.name}</h2>
  ${ENGINES.map((e, k) => {
    const f = facts[k]![i]!;
    return `<div class="clip"><p><b>${e.name}</b> <span>${k === 2 ? "" : `${e.what} · `}${f.seconds.toFixed(0)} s · ${f.lufs.toFixed(0)} LUFS · peak ${f.peak.toFixed(0)} dB</span></p>
    <audio controls preload="none" src="${e.id}-${r.id}.m4a"></audio></div>`;
  }).join("\n  ")}
  <div class="chart" data-for="orchestra-${r.id}" data-seconds="${seconds}">
    <div><span>text</span><u>${places.filter(([p]) => p !== "prose").map(([p, a, b]) => bar(a, b, COLOURS[p]!, p)).join("")}${bar(0.5, rec.end.at + 0.5, "var(--faint)")}</u></div>
    ${rows.map(([n, on]) => `<div><span>${n}</span><u>${on.map(([a, b]) => bar(a, b, "var(--ink)")).join("")}</u></div>`).join("\n    ")}
  </div>
  <p class="note">who plays when, in the orchestra. ${bad.length ? `${bad.length} pairs of held notes a semitone apart, ${bad.reduce((s, c) => s + c.long, 0).toFixed(1)} s in all.` : "no two held notes a semitone apart."}</p>
  <details><summary>the reply</summary><pre>${esc(rec.pieces.map((p) => p.text).join(""))}</pre></details>
</section>`;
});

await Bun.write(`${OUT}/index.html`, `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>nine clips</title>
<style>
:root { --bg:#fff; --ink:#1c1b19; --dim:#77736b; --line:#d9d5cc; --faint:#eeebe4; --acc:#3f8f5c; --red:#c4573a; color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { --bg:#141312; --ink:#e9e6df; --dim:#98938a; --line:#4a463f; --faint:#262421; --acc:#6cc08b; --red:#e0785a; } }
* { box-sizing: border-box; }
body { max-width: 40rem; margin: 0 auto; padding: 3rem 1.25rem 5rem; background: var(--bg); color: var(--ink); font: 16px/1.55 ui-sans-serif, system-ui, sans-serif; }
h1 { font-size: 1.25rem; margin: 0 0 .5rem; } h2 { font-size: 1rem; margin: 3rem 0 1rem; }
p { margin: 0 0 .5rem; } .clip { margin: 0 0 1rem; } .clip p { margin: 0 0 .25rem; } b { font-weight: 600; }
span, .note, summary { color: var(--dim); font-size: .85rem; }
audio { width: 100%; height: 40px; display: block; }
.chart { position: relative; margin: 1.5rem 0 .5rem; } .chart div { display: flex; align-items: center; height: 1.35rem; } .chart span { width: 8.5rem; flex: none; }
.chart u { position: relative; flex: 1; height: .5rem; text-decoration: none; } .chart i { position: absolute; top: 0; bottom: 0; min-width: 1px; border-radius: 1px; }
.chart u i:last-child { z-index: 0; } .chart div:first-child u i:last-child { z-index: -1; }
.chart s { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--red); left: 8.5rem; display: none; }
.key { font-size: .85rem; color: var(--dim); } .key i { display: inline-block; width: .6rem; height: .6rem; margin: 0 .3rem 0 .8rem; border-radius: 1px; } .key i:first-child { margin-left: 0; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 13px/1.5 ui-monospace, monospace; color: var(--dim); }
@media (max-width: 30rem) { .chart span { width: 5.5rem; } .chart s { left: 5.5rem; } }
</style>
<h1>nine clips</h1>
<p>the same three replies through the original, round one and the orchestra. the text lands at the same moments in all three.</p>
<p class="note">each engine has one volume setting, picked so its long reply is as loud as the others' (${LEVEL} LUFS). a short reply is quieter in the orchestra because fewer people are playing.</p>
<p class="key"><i style="background:var(--red)"></i>heading<i style="background:var(--acc)"></i>list<i style="background:var(--dim)"></i>code<i style="background:var(--line)"></i>thinking<i style="background:var(--faint)"></i>prose</p>
${parts.join("\n")}
<script>
for (const chart of document.querySelectorAll(".chart")) {
  const audio = document.querySelector('audio[src="' + chart.dataset.for + '.m4a"]');
  const line = chart.appendChild(document.createElement("s"));
  const tick = () => {
    const u = chart.querySelector("u");
    line.style.left = u.offsetLeft + u.offsetWidth * audio.currentTime / chart.dataset.seconds + "px";
    if (!audio.paused) requestAnimationFrame(tick);
  };
  audio.addEventListener("play", () => { line.style.display = "block"; tick(); });
  audio.addEventListener("seeked", tick);
}
const every = [...document.querySelectorAll("audio")];
for (const a of every) a.addEventListener("play", () => every.forEach((b) => b !== a && b.pause()));
</script>
</html>
`);
for (const [e, f] of facts.entries()) console.log(ENGINES[e]!.name.padEnd(14), f.map((x, i) => `${REPLIES[i]!.name}: ${x.seconds.toFixed(0)}s ${x.lufs.toFixed(1)} LUFS peak ${x.peak.toFixed(1)}`).join("   "));
