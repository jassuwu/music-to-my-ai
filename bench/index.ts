import type { Recording } from "../lab/streams";
import { Host, type Kind } from "./chrome";

/** The whole extension on one page: two chat tabs, the popup, and the two parts you can't see. */
const host = new Host();
const $ = (id: string): HTMLElement => document.getElementById(id)!;
const t0 = performance.now();
const log = (s: string): void => {
  $("log").textContent += `${((performance.now() - t0) / 1000).toFixed(1).padStart(6)}  ${s}\n`;
  $("log").scrollTop = 1e6;
};

/** `srcdoc` would lose the address, so: a real page, and chrome put in before its scripts by the server's /bench/boot.js. */
const frames = new Map<string, HTMLIFrameElement>();
(window as any).chromeFor = (w: Window): unknown => {
  const f = [...frames].find(([, x]) => x.contentWindow === w)!;
  const [kind, tab] = f[0].split(":") as [Kind, string | undefined];
  if (tab !== undefined) see(w as Window & typeof globalThis, Number(tab));
  return host.make(kind, tab === undefined ? undefined : Number(tab));
};
/** A tab believes it's in front only when it is. */
function see(w: Window & typeof globalThis, tab: number): void {
  Object.defineProperty(w.document, "visibilityState", { get: () => (host.front === tab ? "visible" : "hidden") });
  w.document.hasFocus = () => host.front === tab;
}
function frame(key: string, src: string, into: HTMLElement): Promise<HTMLIFrameElement> {
  const f = document.createElement("iframe");
  f.allow = "autoplay";
  frames.set(key, f);
  return new Promise((done) => {
    f.onload = () => done(f);
    f.src = src;
    into.append(f);
  });
}
function shut(key: string): void {
  const [kind, tab] = key.split(":") as [Kind, string | undefined];
  frames.get(key)?.remove();
  frames.delete(key);
  host.drop(kind, tab === undefined ? undefined : Number(tab));
}

let quiet = 0;
host.openPlayer = async () => {
  log("player opened");
  await frame("player", "/ext/player.html", $("hidden"));
  quiet = performance.now();
};
setInterval(() => {
  if (!frames.has("player")) return;
  const busy = playing > 0;
  if (busy) quiet = performance.now();
  if (performance.now() - quiet > 30_000) {
    shut("player");
    log("player closed: half a minute of nothing");
  }
}, 500);

const FRAMES: [number, string][] = [[1, "claude"], [2, "chatgpt"]];
let playing = 0;
async function play(tab: number, reply: string): Promise<unknown> {
  const w = frames.get(`content:${tab}`)!.contentWindow as unknown as { play(r: Recording): Promise<unknown> };
  const rec = (await (await fetch(`/recording/${reply}`)).json()) as Recording;
  log(`tab ${tab}: ${reply}`);
  playing++;
  const r = await w.play(rec);
  setTimeout(() => playing--, 6000);
  log(`tab ${tab}: written ${JSON.stringify(r)}`);
  return r;
}
function front(tab: number): void {
  host.front = tab;
  for (const [t] of FRAMES) {
    $(`t${t}`).classList.toggle("front", t === tab);
    frames.get(`content:${t}`)?.contentWindow?.document.dispatchEvent(new Event("visibilitychange"));
  }
  log(tab ? `tab ${tab} in front` : "looking at something else");
}
function call(on: boolean): void {
  host.tabs.set(9, { audible: on, muted: false });
  host.onUpdated.tell(9, { audible: on });
  log(on ? "a call starts in another tab" : "the call ends");
}
async function popup(): Promise<void> {
  if (frames.has("popup")) shut("popup");
  else await frame("popup", "/ext/popup.html", $("popup"));
}

const bar = $("bar");
const button = (name: string, fn: () => void): void => {
  const b = document.createElement("button");
  b.textContent = name;
  b.onclick = fn;
  bar.append(b);
};
async function main(): Promise<void> {
  await frame("background", "/bench/background.html", $("hidden"));
  for (const [t, s] of FRAMES) await frame(`content:${t}`, `/bench/chat.html?site=${s}`, $(`t${t}`));
  const replies = (await (await fetch("/recordings")).json()) as string[];
  for (const [t, s] of FRAMES) {
    const pick = document.createElement("select");
    pick.append(new Option(`${s}: say…`, ""), ...replies.map((r) => new Option(r)));
    pick.onchange = () => (pick.value && void play(t, pick.value), (pick.value = ""));
    bar.append(pick);
  }
  button("front: 1", () => front(1));
  button("front: 2", () => front(2));
  button("look away", () => front(0));
  button("call starts", () => call(true));
  button("call ends", () => call(false));
  button("⌘⇧M", () => host.onCommand.tell("toggle"));
  button("popup", () => void popup());
  front(1);
  await popup();
  log("ready");
}
Object.assign(window, { bench: { host, play, front, call, popup, frames, shut, playing: () => playing } });
void main();
