/**
 * The chat on the page: a reply that streams in at a chatbot's pace, played by
 * the REAL engine.
 *
 * Nothing here re-implements the extension. The stage, the reader and the
 * voices are imported unmodified from src/, so what a visitor hears is what
 * they get after installing. A piece of text goes on the page and to the band
 * in the same breath, and nothing else makes a sound.
 */
import { AT_HAND, type End, type ReplyEvent } from "../src/core/types";
import { CHOICES, direction } from "../src/directions";
import { rng } from "../src/music/rng";
import { Markdown } from "../src/read/markdown";
import { Reader } from "../src/read/reader";
import { Stage } from "../src/stage/live";
import { chunks, clip, gap } from "./chunks";
import { Paper } from "./paper";
import type { Room } from "./room/room";
import REPLY from "./reply.md" with { type: "text" };

/** What the extension's slider comes to where it starts. */
const VOLUME = 1;
/** Longer than this between the press and the first note and the button says so. */
const PATIENCE = 300;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const play = $<HTMLButtonElement>("play");
const voice = $<HTMLSelectElement>("voice");
const chat = $("chat");
const column = $("column");
const canvas = $<HTMLCanvasElement>("room");
const log = $("log");
const asked = $("asked");
const out = $("out");
const status = $("status");
const own = $<HTMLFormElement>("own");
const field = $<HTMLTextAreaElement>("field");
const send = $<HTMLButtonElement>("send");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const touch = matchMedia("(pointer: coarse)");

/* the voices */

for (const d of CHOICES) voice.append(new Option(d.name.toLowerCase(), d.id));

/* the band */

let stage: Stage | undefined;
let opening: Promise<Stage> | undefined;
let using = "";

/** Called inside a press, never before one: a page may not open the speaker by itself. */
async function open(): Promise<Stage> {
  // Without this an iPhone with its ringer off plays nothing and says nothing.
  const { audioSession } = navigator as { audioSession?: { type: string } };
  if (audioSession) audioSession.type = "playback";
  opening ??= Stage.open({ worklet: "worklet.js", url: (path) => path, volume: VOLUME }).then((made) => {
    made.onGestures((g) => room?.hear(g));
    return (stage = made);
  });
  opening.catch(() => (opening = undefined));
  return opening;
}

async function tune(on: Stage): Promise<void> {
  const id = voice.value;
  if (id === using) return;
  await on.use(id);
  using = id;
}

/** Fetched early, once someone's about to press. The browser keeps it until they do. */
const warmed = new Set<string>();
async function warm(): Promise<void> {
  if (warmed.has(voice.value)) return;
  warmed.add(voice.value);
  try {
    void fetch("worklet.js").catch(() => {});
    for (const id of direction(voice.value).packs) {
      const pack = (await (await fetch(`packs/${id}/pack.json`)).json()) as { zones: { file: string }[] };
      for (const file of new Set(pack.zones.map((z) => z.file))) void fetch(`packs/${id}/${file}`).catch(() => {});
    }
  } catch {
    warmed.clear(); // The press will find out, and say so.
  }
}

/* the room */

let room: Room | undefined;

/** What you hear left the clock this long ago. A bluetooth speaker is a fifth of a second. */
const heard = (): number => (stage ? stage.now() - (stage.ctx.outputLatency || 0) : 0);

const later = (): Promise<void> => new Promise((r) => ("requestIdleCallback" in globalThis ? requestIdleCallback(() => r(), { timeout: 400 }) : setTimeout(r, 30)));

const seats = (): void => void room?.cast(voice.value === "orchestra" ? "" : voice.value);

/**
 * After the page, so the page doesn't wait for it, and only if the browser can.
 * Without it there's still the reply and the music.
 */
async function build(): Promise<void> {
  const from = new URL("room.js", document.baseURI).href;
  const it = (await import(from)) as typeof import("./room/room");
  const made = new it.Room(canvas, heard, () => calm.matches);
  const size = (): void => made.fit(canvas.clientWidth, canvas.clientHeight, { width: column.clientWidth });
  new ResizeObserver(size).observe(canvas);
  size();
  new IntersectionObserver(([e]) => made.see(e!.isIntersecting && !document.hidden)).observe(canvas);
  document.addEventListener("visibilitychange", () => made.see(!document.hidden));
  room = made;
  Object.assign(canvas, { room: made }); // For the bench, and whoever's looking.
  seats();
  canvas.classList.add("on");
  await made.ready(it.EVERYONE, later);
}

/** Tells the room where the words have got to. */
function lamp(piece: string): void {
  if (!room) return;
  const words = document.createTreeWalker(out, NodeFilter.SHOW_TEXT);
  let last: Node | null = null;
  while (words.nextNode()) last = words.currentNode;
  const range = document.createRange();
  if (last) range.selectNodeContents(last);
  else range.selectNode(out);
  const at = [...range.getClientRects()].at(-1) ?? out.getBoundingClientRect();
  const box = canvas.getBoundingClientRect();
  const low = log.getBoundingClientRect().bottom - 16;
  room.say(((at.right - box.left) / box.width) * 2 - 1, 1 - ((Math.min(low, at.bottom) - box.top) / box.height) * 2, Math.min(1, piece.length / 8));
}

/* the chat's own scroll: with the newest line, unless you've gone up to read */

let following = true;
let top = 0;

function edges(): void {
  const below = log.scrollHeight - log.clientHeight - log.scrollTop;
  // Somewhere to stop with the tab key only when there's something to scroll.
  log.tabIndex = log.scrollHeight > log.clientHeight + 1 ? 0 : -1;
  log.style.setProperty("--above", `${Math.min(40, Math.max(0, log.scrollTop))}px`);
  log.style.setProperty("--below", `${following ? 0 : Math.min(40, Math.max(0, below))}px`);
}

log.addEventListener(
  "scroll",
  () => {
    // Nothing here ever scrolls up by itself, so that was the reader.
    if (log.scrollTop < top - 2) following = false;
    if (log.scrollHeight - log.clientHeight - log.scrollTop < 8) following = true;
    top = log.scrollTop;
    edges();
  },
  { passive: true },
);

function follow(): void {
  if (following) log.scrollTo({ top: log.scrollHeight, behavior: calm.matches ? "auto" : "smooth" });
  edges();
}

/* a reply */

interface Reply {
  readonly text: string;
  /** Ours has a question over it. Yours is just a reply. */
  readonly ours: boolean;
}

const paper = new Paper(out);
let reply: Reply = { text: REPLY.trim(), ours: true };
/** Goes up with every start and stop. Whatever began under an older one gives up. */
let take = 0;
let busy = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let end: ((how: End["how"]) => void) | undefined;

function finish(how: End["how"]): void {
  take++;
  clearTimeout(timer);
  // Pressed again while it was still loading: nothing has been played yet.
  play.textContent = end ? "play it again" : "play a reply";
  end?.(how);
  end = undefined;
  busy = false;
  room?.hushed();
  out.classList.remove("typing");
  status.textContent = how === "done" ? "finished" : "stopped";
}

async function start(next: Reply): Promise<void> {
  if (busy) finish("stopped");
  const mine = ++take;
  reply = next;
  busy = true;

  asked.hidden = !next.ours;
  paper.clear();
  out.classList.remove("typing");
  chat.classList.add("open");
  // Pasted from further down, or a short screen: the room is where it happens.
  chat.scrollIntoView({ block: "nearest", behavior: calm.matches ? "auto" : "smooth" });
  following = true;
  top = log.scrollTop = 0;
  edges();
  status.textContent = "";

  const slow = setTimeout(() => (play.textContent = "loading…"), PATIENCE);
  let band: Stage;
  try {
    band = await open();
    // Stopped by the phone, or by itself after a silence. Only a press may wake it.
    if (band.ctx.state !== "running") void band.ctx.resume().catch(() => {});
    await tune(band);
  } catch (error) {
    console.warn(error);
    if (mine !== take) return;
    busy = false;
    play.textContent = "didn't load, try again";
    return;
  } finally {
    clearTimeout(slow);
  }
  if (mine !== take) return;

  play.textContent = "stop";
  status.textContent = "playing";
  out.classList.add("typing");
  perform(band, next.text, mine);
}

function perform(band: Stage, text: string, mine: number): void {
  const r = rng(mine);
  const markdown = new Markdown();
  const reader = new Reader(`take ${mine}`, "site", mine);
  const hear = (e: ReplyEvent | null): void => void (e && band.hear(e, AT_HAND));
  const pieces = chunks(text, r);
  let waited = 0;

  band.hush(0.3); // The last one may still be ringing.
  hear(reader.begin(band.now()));
  end = (how) => {
    if (how === "done") {
      // It may be holding on to the start of a line, in case it was a heading.
      for (const a of markdown.write(band.now(), "\n")) if (a.text.trim()) hear(reader.read(a));
      paper.finish();
      follow();
    }
    hear(reader.end(band.now(), how));
  };

  const step = (): void => {
    if (mine !== take) return;
    if (band.ctx.state !== "running") {
      // A phone call, or another app. The text waits for the sound, but not for ever.
      if (++waited > 40) return finish("stopped");
      if (waited % 10 === 0) void band.ctx.resume().catch(() => {});
      timer = setTimeout(step, 50);
      return;
    }
    waited = 0;
    const piece = pieces.shift();
    if (piece === undefined) return finish("done");
    paper.write(piece);
    for (const a of markdown.write(band.now(), piece)) hear(reader.read(a));
    follow();
    lamp(piece);
    timer = setTimeout(step, gap(r));
  };
  step();
}

/* Vercel Web Analytics, queued by the shim in index.html. Custom events are a
   Pro feature; on Hobby the call is a no-op. It says which voice, and never
   anything about text someone pasted. */
declare const va: undefined | ((kind: string, event: { name: string; data?: Record<string, string> }) => void);

play.addEventListener("click", () => {
  if (busy) return finish("stopped");
  if (typeof va === "function") va("event", { name: "demo played", data: { voice: voice.value } });
  void start(reply);
});
for (const near of ["pointerenter", "pointerdown", "focus"]) play.addEventListener(near, () => void warm());

voice.addEventListener("change", () => {
  seats();
  room?.clear();
  if (!busy || !stage) return;
  // Whoever is playing plays on until the next one has sat down.
  void tune(stage).catch(() => {
    voice.value = using;
    seats();
  });
});

/* your own text. It goes no further than this page. */

function fit(): void {
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight}px`;
  send.hidden = field.value.trim() === "";
}

field.addEventListener("input", fit);
field.addEventListener("focus", () => void warm());
field.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  own.requestSubmit();
});
// The space around the line is the line, for a thumb.
own.addEventListener("click", (e) => {
  if (e.target === own) field.focus();
});
own.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = field.value.replace(/\r\n?/g, "\n").replace(/^\s*\n/, "").trimEnd();
  if (!text) return;
  field.value = "";
  fit();
  if (touch.matches) field.blur(); // Puts the keyboard away.
  void start({ text: clip(text), ours: false });
});

/* When the page has settled. */
if (document.readyState === "complete") void build().catch(() => {});
else addEventListener("load", () => void later().then(build).catch((e: unknown) => console.warn(e)));
