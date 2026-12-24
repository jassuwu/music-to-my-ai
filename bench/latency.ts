/**
 * How long from text touching the page to sound leaving the speaker, with the
 * built extension on the bench in a real browser.
 *
 *   warm   the player is already up
 *   cold   Chrome had closed it: open the page, fetch and decode the notes, start
 *
 *   bun bench/latency.ts [direction...]
 */
import { loadavg } from "node:os";
import { CHOICES } from "../src/directions";
import { browser } from "./drive";
import { answers } from "./serve";

/** Runs on the bench. `reply` is played into tab 1. */
async function measure(sound: string): Promise<object> {
  const { bench, heard } = window as any;
  const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const chat = bench.frames.get("content:1").contentWindow;
  for (let i = 0; i < 200 && !heard.ready; i++) await nap(50);
  if (bench.frames.has("popup")) bench.shut("popup");
  await chat.chrome.storage.local.set({ sound, volume: 0.6 });
  await nap(300);
  const mid = (x: number[], q = 0.5): number => Math.round([...x].sort((a, b) => a - b)[Math.floor(x.length * q)] ?? NaN);
  const run = async (reply: string, pieces: number): Promise<{ first: number; pipe: number[]; note: number[]; begun: number }> => {
    heard.notes.length = 0;
    chat.landed.length = 0;
    const begun = performance.timeOrigin + performance.now();
    await bench.play(1, reply, pieces);
    await nap(1500);
    const causes = new Map<number, number>();
    for (const n of heard.notes) causes.set(n.cause, Math.min(causes.get(n.cause) ?? Infinity, n.at));
    const pipe: number[] = [];
    const note: number[] = [];
    for (const [cause, at] of causes) {
      // The piece it answers: the last one to land before the player heard of it.
      const piece = chat.landed.findLast((t: number) => t <= cause);
      if (piece === undefined || cause - piece > 400) continue;
      pipe.push(cause - piece);
      note.push(at - piece);
    }
    return { first: Math.min(...heard.notes.map((n: any) => n.at)) - chat.landed[0], pipe, note, begun };
  };

  if (bench.frames.has("player")) bench.shut("player");
  heard.ready = 0;
  const cold = await run("essay", 12);
  const opened = heard.ready;
  const warm = await run("essay", 40);
  return {
    sound,
    "cold: ready after": Math.round(opened - cold.begun - 700),
    "cold: first note": Math.round(cold.first),
    "warm: first note": Math.round(warm.first),
    "to the player": mid(warm.pipe),
    "to the speaker": mid(warm.note),
    "p95": mid(warm.note, 0.95),
    notes: warm.note.length,
    "output ms": Math.round((heard.ctx.outputLatency || heard.ctx.baseLatency) * 1000),
    state: heard.ctx.state,
    loudest: +heard.loudest.toFixed(3),
    trouble: heard.trouble,
  };
}

const wanted = process.argv.slice(2);
const answer = await answers(!process.env.BUILT);
const b = await browser(["--autoplay-policy=no-user-gesture-required"]);
try {
  const rows: object[] = [];
  for (const d of CHOICES.filter((c) => wanted.length === 0 || wanted.includes(c.id))) {
    const t = await b.open("http://localhost/", [1200, 800], answer);
    await t.evaluate("new Promise((ok, no) => { const t = setInterval(() => { if (document.getElementById('log').textContent.includes('ready')) { clearInterval(t); ok(1); } }, 50); setTimeout(() => no(new Error('bench never got ready: ' + document.getElementById('log').textContent)), 20000); })");
    rows.push(await t.evaluate(`(${measure.toString()})(${JSON.stringify(d.id)})`));
    await t.close();
  }
  console.log(b.version, "load", loadavg()[0]!.toFixed(0), "(all in ms)");
  for (const r of rows) console.log(r);
} finally {
  await b.close();
}
