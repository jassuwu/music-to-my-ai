import type { Note, Place, ReplyEvent } from "../src/core/types";
import { SETTINGS, type Kept, type Message, type Settings, type ToPopup } from "../src/extension/wire";
import { House } from "../src/stage/house";
import type { Recording } from "../lab/replay";
import type { Mood, Show } from "./show";
import type { Far } from "./stand";

/** What the popup calls the site it's on. */
const HERE = "this page";

/**
 * The extension's popup, on the page, working. The page is the chat it's
 * reading and the player it's talking to: what the page says shows up in it,
 * and what's set in it goes for the page.
 *
 * Call it last: it listens in on the hooks `show` has by then. `heard` is told
 * whether any of it can be. What comes back turns it all off, or on again,
 * whatever it was in here that had shut it up.
 */
export function pocket(frame: HTMLIFrameElement, show: Show, heard: (yes: boolean) => void = () => {}): (on: boolean) => void {
  let settings: Settings = { ...SETTINGS, sound: show.sound };
  let kept: Kept | null = null;
  /** The words of it. The popup never has those, the page does. */
  let keptWords: Recording | null = null;
  let take: ReplyEvent[] = [];
  let talking: { from: string; place: Place } | null = null;
  let again = false;
  let tell: (m: ToPopup) => void = () => {};
  const watchers: (() => void)[] = [];
  const house = new House();

  const reading = (): boolean => settings.on && !settings.skip.includes(HERE);
  // Something they asked to hear again is for them, wherever they're looking.
  const audible = (): boolean => reading() && (again || !(settings.away && document.visibilityState === "visible"));
  const level = (): void => {
    house.wish({ volume: settings.volume, muted: !audible() });
    show.volume = house.level(0);
    heard(audible());
  };
  const report = (): void => tell({ t: "now", playing: talking && reading() ? [{ ...talking }] : [], quiet: false, seen: settings.away && document.visibilityState === "visible", again, trouble: "" });

  function change(s: Partial<Settings>): void {
    const was = reading();
    settings = { ...settings, ...s };
    // What it remembers of a place it's told to stay out of goes too.
    if (settings.skip.includes(HERE)) {
      kept = keptWords = null;
      if (again) show.stop();
    }
    level();
    if (reading() && !was) catchUp();
    report();
    for (const fn of watchers) fn();
  }

  /** What there is to draw, for a popup that wasn't looking. */
  function catchUp(): void {
    const events = take.length > 0 ? take : kept?.events;
    if (events) tell({ t: "sofar", events: [...events] });
    if (kept) tell({ t: "kept", kept });
  }

  /** From down here the words are out of sight, so the light goes once round the popup instead. */
  const round = (k: number): readonly [number, number] => {
    const r = frame.getBoundingClientRect();
    let far = (k * 2 + 0.1) * (r.width + r.height);
    if (far < r.width) return [r.left + far, r.top];
    if ((far -= r.width) < r.height) return [r.right, r.top + far];
    if ((far -= r.height) < r.width) return [r.right - far, r.bottom];
    return [r.left, r.bottom - (far - r.width)];
  };

  async function replay(sound: string): Promise<void> {
    await show.wake();
    await show.use(sound);
    // Nothing finished yet: then it's whatever it was in the middle of.
    const words = keptWords ?? show.last;
    if (!words || !reading()) return;
    show.spot = round;
    show.play(words);
    again = words === keptWords;
    level();
    report();
  }

  const far: Far = {
    here: HERE,
    get settings() { return settings; },
    get kept() { return kept; },
    change(s) {
      const loud = show.loud;
      const turned = (s.on === true && !settings.on) || (s.sound !== undefined && s.sound !== settings.sound);
      change(s);
      if (s.sound !== undefined) void show.use(s.sound);
      // It was only showing until now. They've asked to hear it.
      if (!turned || loud || !talking) return;
      show.spot = round;
      void show.wake().then(() => show.last && show.play(show.last));
    },
    ask(m: Message) {
      if (m.t === "wake") return reading();
      if (m.t === "again") void replay(m.sound);
      if (m.t === "hush") show.stop();
      return undefined;
    },
    watch: (fn) => void watchers.push(fn),
    open(to) {
      tell = to;
      catchUp();
      report();
    },
  };

  const { onBooked, onNote, onMood } = show;
  show.onBooked = (e) => {
    onBooked(e);
    // Somebody picked another sound somewhere else on the page.
    if (show.sound !== settings.sound) change({ sound: show.sound });
    if (e.type === "begin") take = [];
    take.push(e);
    if (e.type === "begin") {
      if (!again) talking = { from: HERE, place: "prose" };
      if (reading()) tell({ t: "begin" });
      report();
    } else if (e.type === "stroke") {
      if (reading()) tell({ t: "stroke", stroke: e, now: show.now() });
      if (!talking || talking.place === e.place) return;
      talking.place = e.place;
      report();
    } else {
      if (talking && reading()) {
        const from = take[0]!.at;
        kept = { from: HERE, events: take.map((x) => ({ ...x, at: x.at - from })) };
        keptWords = show.last;
        tell({ t: "kept", kept });
      }
      talking = null;
      take = [];
      report();
    }
  };
  show.onNote = (n: Note) => {
    onNote(n);
    if (audible() || (reading() && !show.loud)) tell({ t: "gestures", list: [n], now: show.now() });
  };
  show.onMood = (m: Mood) => {
    onMood(m);
    if (m === "playing") return;
    // Stopped half way. It isn't worth keeping.
    if (m === "idle") talking = null;
    again = false;
    level();
    report();
  };

  document.addEventListener("visibilitychange", level);
  const key = (e: KeyboardEvent): void => {
    if (e.code !== "KeyM" || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    change({ on: !settings.on });
  };
  document.addEventListener("keydown", key);

  let plugged: unknown;
  const plug = (): void => {
    const w = frame.contentWindow as (Window & typeof globalThis & { plug?: (f: Far) => void }) | null;
    if (!w?.plug || w.plug === plugged) return;
    plugged = w.plug;
    watchers.length = 0;
    w.plug(far);
    w.document.addEventListener("keydown", key);
    // Before anything waits for anything: a browser wants the click itself.
    w.document.addEventListener("click", (e) => {
      if ((e.target as Element).matches("#sounds input, #again, #on:checked")) void show.wake();
    }, true);
    // Chrome's own page for shortcuts, and only Chrome can open it.
    w.document.querySelector<HTMLButtonElement>("#key")!.disabled = true;
    // As tall as what's in it, as Chrome would have it.
    new w.ResizeObserver(() => (frame.style.height = `${w.document.body.offsetHeight}px`)).observe(w.document.body);
  };
  level();
  frame.addEventListener("load", plug);
  plug();
  return (yes) => change(yes ? { on: true, away: false, skip: settings.skip.filter((s) => s !== HERE) } : { on: false });
}
