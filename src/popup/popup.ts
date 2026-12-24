import type { Pack, Place, ReplyEvent } from "../core/types";
import { CHOICES, direction } from "../directions";
import { change, onSettings, settings } from "../extension/settings";
import { soundOf } from "../extension/sound";
import { send, WHERE, type Kept, type Settings, type ToPopup } from "../extension/wire";
import { noteLight, shown } from "../look/colour";
import { Lines } from "../look/lines";
import { SITES } from "../sites";
import { fetchPack } from "../stage/packs";
import { rendering, score } from "../stage/perform";
import { wav } from "../stage/wav";

/** Is it on, what is it playing, how do I stop it. In that order. */
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const on = $<HTMLInputElement>("on");
const volume = $<HTMLInputElement>("volume");
const away = $<HTMLInputElement>("away");
const over = $<HTMLInputElement>("over");
const skip = $<HTMLInputElement>("skip");
const againButton = $<HTMLButtonElement>("again");
const keepButton = $<HTMLButtonElement>("keep");

const DOING: Record<Place, string> = {
  thinking: "thinking", prose: "talking", heading: "talking", list: "making a list", quote: "quoting", table: "drawing a table", code: "writing code", tool: "using a tool",
};

let now: Settings;
let here: string | undefined;
let port: chrome.runtime.Port | null = null;
/** The last one that finished: what "again" and "keep it" are about. */
let last: Kept | null = null;
let live: Extract<ToPopup, { t: "now" }> | null = null;
/** Is there a hidden page to play from? Not every browser has one. */
let able = true;
/** Audio clock minus this page's clock. */
let offset = 0;

const lines = new Lines($("lines"), () => performance.now() / 1000 + offset);
lines.calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

function show(): void {
  on.checked = now.on;
  $("on-word").textContent = now.on ? "on" : "off";
  const sound = soundOf(now);
  document.body.classList.toggle("off", !now.on);
  // Not under someone's finger. What we hear back is always a moment old.
  if (document.activeElement !== volume) volume.value = String(Math.round(now.volume * 100));
  away.checked = now.away;
  over.checked = now.over;
  // Only worth the room when it's what's keeping us quiet, or was.
  $("over-row").hidden = !now.over && !live?.quiet;
  skip.checked = here !== undefined && now.skip.includes(here);
  $("skip-row").hidden = here === undefined;
  $("skip-word").textContent = `not on ${here}`;
  for (const r of document.querySelectorAll<HTMLInputElement>("#sounds input")) r.checked = r.value === sound;
  if (last && now.skip.includes(last.from)) last = null;
  const busy = (live?.playing.length ?? 0) > 0;
  againButton.disabled = !now.on || !last || busy;
  againButton.textContent = live?.again ? "stop" : "play the last one again";
  // Not while it works: that would take the keyboard away from whoever pressed it.
  keepButton.disabled = !keeping && (!last || busy);
  // Said aloud by a screen reader when it matters. Not "talking", "making a
  // list", "talking" all the way through a reply.
  const line = $("state");
  line.setAttribute("aria-live", busy && !live?.trouble && !live?.quiet ? "off" : "polite");
  const text = state();
  if (line.textContent !== text) line.textContent = text;
}

function state(): string {
  if (!able) return "this browser has nowhere for me to play from. chrome does.";
  if (!now.on) return "off. nothing is being read.";
  if (live?.trouble === "blocked") return "the browser isn't letting any sound out. are your speakers there?";
  if (live?.trouble === "broken") return "something of mine broke. give it half a minute, then try again.";
  if (live?.quiet) return "another tab is making sound, so i'm not.";
  if (live?.again) return "the last one, again.";
  const playing = live?.playing ?? [];
  if (playing.length === 1) return `${playing[0]!.from} is ${DOING[playing[0]!.place]}.`;
  if (playing.length > 1) return `${playing.map((p) => p.from).join(", ")}, all at once.`;
  if (here && now.skip.includes(here)) return `not playing ${here}. you said.`;
  if (here) return `waiting for ${here} to say something.`;
  return `can't read this page. if it's ${SITES.slice(0, 2).map((s) => s.id).join(" or ")}, reload it.`;
}

function draw(events: readonly ReplyEvent[]): void {
  lines.clear();
  for (const e of events) if (e.type === "stroke") lines.stroke(e);
}

function told(m: ToPopup): void {
  if ("now" in m) offset = m.now - performance.now() / 1000;
  if (m.t === "sofar") draw(m.events);
  else if (m.t === "kept") last = m.kept;
  else if (m.t === "begin") lines.clear();
  else if (m.t === "stroke") lines.stroke(m.stroke);
  else if (m.t === "gestures") {
    for (const g of m.list) {
      lines.note(g);
      if (g.type === "note" && g.role !== "bass") {
        const [r, gr, b] = noteLight(g.midi);
        document.documentElement.style.setProperty("--lit", `rgb(${shown(r)} ${shown(gr)} ${shown(b)})`);
      }
    }
  } else live = m;
  show();
}

/** Open the player, so a choice can be heard at once. It may have gone to sleep while this was open. */
async function reach(): Promise<void> {
  if (port || !now.on || !able) return;
  if (!(await send<boolean>({ to: "background", t: "wake" }))) return;
  if (port) return;
  port = chrome.runtime.connect({ name: "popup" });
  port.onMessage.addListener(told);
  port.onDisconnect.addListener(() => {
    port = null;
    live = null;
    show();
  });
}

/** Play it, waking the player first if it has dozed off. */
async function again(sound: string): Promise<void> {
  await reach();
  await send({ to: "player", t: "again", sound });
}

let keeping = false;
/** The last reply as a file. Played again from its rhythm; the words were never here. */
async function keep(): Promise<void> {
  if (keeping || !last) return;
  const { events } = last;
  keeping = true;
  show();
  try {
    const d = direction(soundOf(now));
    const ctx = new OfflineAudioContext(2, 1, 48000);
    const packs = new Map<string, Pack>();
    await Promise.all(d.packs.map(async (id) => packs.set(id, await fetchPack(id, (p) => chrome.runtime.getURL(p), ctx))));
    const gestures = score(d, events, 1);
    const until = (events[events.length - 1]?.at ?? 0) + 7;
    const job = rendering(d.build(48000, packs, 1), gestures, { rate: 48000, from: 0, seconds: until });
    let step = job.next();
    while (!step.done) {
      keepButton.textContent = `${Math.round(step.value * 100)}%`;
      await new Promise((r) => setTimeout(r));
      step = job.next();
    }
    const { l, r } = step.value;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([wav(l, r, 48000) as BlobPart], { type: "audio/wav" }));
    a.download = `a reply, ${d.name}.wav`;
    a.click();
    keepButton.textContent = "kept";
  } catch {
    keepButton.textContent = "couldn't";
  }
  keeping = false;
  show();
  setTimeout(() => (keepButton.textContent = "keep it"), 1800);
}

async function main(): Promise<void> {
  now = await settings();
  able = typeof chrome.offscreen !== "undefined";
  for (const d of CHOICES) {
    const row = document.createElement("label");
    row.className = "sound";
    row.innerHTML = '<input type="radio" name="sound" /><span><b></b> <small></small></span>';
    const input = row.querySelector("input")!;
    input.value = d.id;
    row.querySelector("b")!.textContent = d.name;
    row.querySelector("small")!.textContent = d.about ?? "";
    input.addEventListener("change", () => {
      now = { ...now, sound: d.id };
      void change({ sound: d.id }).then(() => {
        // Something's playing: it changes under you. Otherwise, a reminder of what it does.
        if (!live?.playing.length) void again(d.id);
      });
      show();
    });
    $("sounds").append(row);
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) here = await chrome.tabs.sendMessage(tab.id, WHERE).catch(() => undefined);
  last = (await send<Kept | null>({ to: "background", t: "last" })) ?? null;
  if (last) draw(last.events);
  const commands = await chrome.commands.getAll();
  const shortcut = commands.find((c) => c.name === "toggle")?.shortcut;
  // Chrome gives a shortcut only if nobody else has it. Then it's theirs to pick.
  const key = $("key");
  key.textContent = shortcut || "no shortcut yet";
  key.setAttribute("aria-label", shortcut ? `on and off is ${shortcut}. change it` : "pick a shortcut for on and off");
  key.addEventListener("click", () => void chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));
  show();
  await reach();

  /** Show it now. Chrome gets round to telling us in a moment. */
  const set = (s: Partial<Settings>): void => {
    now = { ...now, ...s };
    show();
    void change(s);
  };
  on.addEventListener("change", () => set({ on: on.checked }));
  volume.addEventListener("input", () => set({ volume: Number(volume.value) / 100 }));
  away.addEventListener("change", () => set({ away: away.checked }));
  over.addEventListener("change", () => set({ over: over.checked }));
  skip.addEventListener("change", () => {
    if (here) set({ skip: skip.checked ? [...now.skip, here] : now.skip.filter((s) => s !== here) });
  });
  againButton.addEventListener("click", () =>
    void (live?.again ? send({ to: "player", t: "hush" }) : again(soundOf(now))),
  );
  keepButton.addEventListener("click", () => void keep());
  onSettings((s) => {
    now = s;
    show();
    void reach();
  });
}

void main();
