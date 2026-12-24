import { CHOICES } from "../directions";
import { change, onSettings, settings } from "../extension/settings";
import { soundOf } from "../extension/sound";
import { isFor, send, WHERE, type FromPopup, type Settings, type ToPopup } from "../extension/wire";
import { SITES } from "../sites";

/** Native controls and nothing else. Picking a voice plays it. */
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const volume = $<HTMLInputElement>("volume");
const mute = $<HTMLInputElement>("mute");
const over = $<HTMLInputElement>("over");

let now: Settings;
let port: chrome.runtime.Port | null = null;
let live: ToPopup | null = null;
/** This tab was open before the extension was, so there's nothing of ours in it. */
let stale = false;
/** Is there a hidden page to play from? Not every browser has one. */
const able = typeof chrome.offscreen !== "undefined";

const labelled = (type: "radio" | "checkbox", name: string, text: string, checked: () => boolean, onChange: (input: HTMLInputElement) => void): HTMLLabelElement => {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = type;
  input.name = name;
  input.addEventListener("change", () => onChange(input));
  shows.push(() => void (input.checked = checked()));
  label.append(input, text);
  return label;
};
/** What to do to make each control show what's set. */
const shows: (() => void)[] = [];

function show(): void {
  for (const f of shows) f();
  // Not under someone's finger. What we hear back is always a moment old.
  if (document.activeElement !== volume) volume.value = String(Math.round(now.volume * 100));
  mute.checked = !now.on;
  over.checked = now.over;
  const text = why();
  if ($("why").textContent !== text) $("why").textContent = text;
}

/** Why it's silent, if there's a reason that isn't already on show. */
function why(): string {
  if (!able) return "this browser can't play it. chrome can.";
  if (!now.on) return "";
  if (live?.trouble === "blocked") return "the browser isn't letting any sound out.";
  if (live?.trouble === "broken") return "something broke. try again in half a minute.";
  if (live?.quiet) return "quiet, because another tab is playing or just was.";
  if (stale) return "this tab was open before the extension was. if it's a chat, reload it.";
  if (now.volume < 0.005) return "the volume is at zero.";
  return "";
}

/** Show it now. Chrome gets round to telling us in a moment. */
function set(s: Partial<Settings>): Promise<void> {
  now = { ...now, ...s };
  show();
  return change(s);
}

/** Have the player open, so a choice can be heard at once. */
async function reach(): Promise<void> {
  if (port || !now.on || !able) return;
  if (await send<boolean>({ to: "background", t: "wake" })) join();
}

function join(): void {
  if (port) return;
  const p = (port = chrome.runtime.connect({ name: "popup" }));
  // So it knows that this page is still the one you're looking at.
  void tab.then((t) => port === p && p.postMessage({ t: "over", tab: t?.id } satisfies FromPopup)).catch(() => {});
  p.onMessage.addListener((m: ToPopup) => {
    live = m;
    show();
  });
  p.onDisconnect.addListener(() => {
    port = null;
    live = null;
    show();
  });
}

/** The tab this is open over. */
const tab = chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => t);

async function isStale(): Promise<void> {
  const id = (await tab)?.id;
  if (id === undefined) return;
  const { before = [] } = (await chrome.storage.session.get("before")) as { before?: number[] };
  stale = before.includes(id) && !(await chrome.tabs.sendMessage(id, WHERE).catch(() => null));
}

/** The one Chrome really gave it, which may be none. */
async function shortcut(): Promise<void> {
  $("shortcut").textContent = (await chrome.commands.getAll()).find((c) => c.name === "toggle-mute")?.shortcut ?? "";
}

async function main(): Promise<void> {
  now = await settings();
  $("voices").replaceChildren(
    ...CHOICES.map((d) =>
      labelled("radio", "voice", d.name, () => soundOf(now) === d.id, () => {
        void set({ sound: d.id })
          .then(reach)
          .then(() => send({ to: "player", t: "sample", sound: d.id }));
      }),
    ),
  );
  $("sites").replaceChildren(
    ...SITES.map(({ id, host }) =>
      labelled("checkbox", id, host.replace(/^www\./, ""), () => !now.skip.includes(id), (input) => {
        void set({ skip: input.checked ? now.skip.filter((s) => s !== id) : [...now.skip, id] });
      }),
    ),
  );
  volume.addEventListener("input", () => void set({ volume: Number(volume.value) / 100 }));
  mute.addEventListener("change", () => void set({ on: !mute.checked }));
  over.addEventListener("change", () => void set({ over: over.checked }));
  show();
  for (const asked of [isStale(), shortcut()]) void asked.then(show, show);
  // Chrome closes the player when it's been quiet for a while, and the next
  // reply opens it again. It says hello to the background, and that's heard here too.
  chrome.runtime.onMessage.addListener((m: unknown) => {
    if (isFor("background", m) && m.t === "hello") join();
  });
  onSettings((s) => {
    now = s;
    show();
    void reach();
  });
  void reach();
}

void main();
