/**
 * The demo on the landing page: a fake reply, streamed at claude.ai's measured
 * rate, played by the REAL engine.
 *
 * Nothing here re-implements the extension. `src/core/{sampler,engine,mapping}`
 * and `src/instruments` are imported unmodified, exactly as the tuning harness
 * does it, so what a visitor hears on this page is what they get after
 * installing. The only shim is the one line below.
 */
import type { Chunk } from "../src/core/types";
import { Sampler } from "../src/core/sampler";
import { Engine } from "../src/core/engine";
import { INSTRUMENTS, DEFAULT_INSTRUMENT_ID, getInstrument } from "../src/instruments";

/* The sampler fetches through chrome.runtime.getURL, which does not exist on a
   web page. Sample paths are already relative ("samples/kalimba/60.mp3") and
   the build copies them next to this script, so the shim is identity. */
(globalThis as unknown as { chrome: typeof chrome }).chrome = {
  runtime: { getURL: (path: string) => path },
} as typeof chrome;

/** The reply the page performs. It explains itself while being the example. */
const REPLY =
  "one note per piece of this reply. nothing loops underneath, and no " +
  "backing track is waiting for me to finish. a short answer gives you a " +
  "phrase. a long one gives you a longer piece of music. this is roughly " +
  "what your last chat with an ai sounded like.";

/* Gaps between Chunks, cycled. Averages 149ms — 6.7/sec, between claude.ai's
   measured 4.8 and chatgpt.com's 6.6 (ticket 0006). A fixed interval is the
   thing that makes this read as a typewriter rather than as playing: at one
   note every 208ms, exactly on the beat, the ear hears a metronome and stops
   listening. Real streams stumble, and the stumble is what sounds like music. */
const GAPS = [160, 104, 215, 138, 126, 186, 96, 170];

/* Chunk sizes on the real sites are wildly uneven: median 33 chars on
   claude.ai, 3 on chatgpt.com, occasional bursts far past either. A fixed
   split sounds metronomic and undersells the thing, so this cycles through a
   spread of targets and breaks on word boundaries. Smaller targets than the
   claude.ai median on purpose — more Chunks in the same sentence is more
   notes, and this reply is short enough that it needs them. */
const SIZES = [5, 14, 3, 21, 8, 11, 4, 18, 7, 25];

function split(text: string): string[] {
  const words = text.split(" ");
  const out: string[] = [];
  let buf = "";
  let i = 0;
  for (const word of words) {
    buf += (buf ? " " : "") + word;
    if (buf.length >= (SIZES[i % SIZES.length] ?? 14)) {
      out.push(buf);
      buf = "";
      i++;
    }
  }
  if (buf) out.push(buf);
  return out;
}

const $ = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

const play = $<HTMLButtonElement>("play");
const voice = $<HTMLSelectElement>("voice");
const out = $<HTMLParagraphElement>("out");

for (const inst of INSTRUMENTS) {
  const option = document.createElement("option");
  option.value = inst.id;
  option.textContent = inst.label.toLowerCase();
  voice.append(option);
}
voice.value = DEFAULT_INSTRUMENT_ID;

let ctx: AudioContext | undefined;
let sampler: Sampler | undefined;
let engine: Engine | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/* Built inside the click, not before it: Chrome refuses to start an
   AudioContext without a gesture and logs a warning for every one created
   early. Same reasoning as src/core/unlock.ts. */
async function wake(): Promise<Engine> {
  if (!ctx) {
    ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = 0.6;
    master.connect(ctx.destination);
    sampler = new Sampler(ctx, master);
    engine = new Engine(ctx, sampler, getInstrument(voice.value), master);
    engine.start();
  }
  const instrument = getInstrument(voice.value);
  engine!.setInstrument(instrument);
  await sampler!.load(instrument);
  return engine!;
}

async function start(): Promise<void> {
  clearTimeout(timer);
  const engine = await wake();

  const pieces = split(REPLY);
  let i = 0;
  out.textContent = "";
  out.classList.add("typing");
  play.disabled = true;
  play.textContent = "playing";

  /* A chain of timeouts rather than one interval, so the gap between Chunks
     can change from one to the next. That is the whole difference between
     this sounding played and sounding typed. */
  const next = (): void => {
    const piece = pieces[i++];
    if (piece === undefined) {
      engine.onStreamEnd();
      out.classList.remove("typing");
      play.disabled = false;
      play.textContent = "play it again";
      return;
    }
    const text = (i === 1 ? "" : " ") + piece;
    out.textContent += text;
    const chunk: Chunk = {
      text,
      chars: text.length,
      isCode: false,
      endsSentence: /[.!?]$/.test(piece),
      at: ctx!.currentTime,
    };
    engine.onChunk(chunk);
    timer = setTimeout(next, GAPS[i % GAPS.length] ?? 150);
  };

  next();
}

/* Vercel Web Analytics, queued by the shim in index.html. Custom events are a
   Pro feature; on Hobby the call is a no-op that costs nothing and starts
   reporting the day the plan changes. Nothing here identifies anyone. */
declare const va: undefined | ((kind: string, event: { name: string; data?: Record<string, string> }) => void);

play.addEventListener("click", () => {
  if (typeof va === "function") {
    va("event", { name: "demo played", data: { voice: voice.value } });
  }
  void start();
});
voice.addEventListener("change", () => void wake());
