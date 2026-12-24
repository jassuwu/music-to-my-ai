import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { Recording } from "../lab/replay";
import type { Note, ReplyEvent } from "../src/core/types";
import type { ToPopup } from "../src/extension/wire";
import { pocket } from "../site/pocket";
import type { Far } from "../site/stand";

/** The page, as much of it as the popup leans on. */
function talker() {
  const it = {
    sound: "felt", loud: false, volume: 1, last: null as Recording | null, clock: 10, played: [] as string[], stopped: 0, woken: 0,
    onBooked: (_: ReplyEvent) => {}, onNote: (_: Note) => {}, onMood: (_: string) => {},
    now: () => it.clock,
    wake: async () => void (it.woken++, (it.loud = true)),
    use: async (s: string) => void (it.sound = s),
    stop: () => (it.stopped++, it.onMood("idle")),
    play: (r: Recording) => (it.onMood("idle"), it.played.push(r.id), (it.last = r), it.onMood("playing")),
    /** A whole reply goes by, or the first so many events of one. */
    say(id: string, events = 9): void {
      it.play({ id, title: "", site: "claude", pieces: [], end: { at: 1, how: "done" } });
      const all = [{ type: "begin", from: "claude", seed: 1 }, ...Array.from({ length: 7 }, (_, i) => ({ type: "stroke", place: i < 3 ? "prose" : "code" })), { type: "end", how: "done", asked: false }];
      for (const e of all.slice(0, events)) it.onBooked({ ...e, stream: id, at: (it.clock += 0.5) } as never);
    },
  };
  return it;
}
let win: Window;
const globals = globalThis as Record<string, unknown>;
beforeEach(() => {
  win = new Window();
  globals.document = win.document;
});
afterEach(async () => {
  delete globals.document;
  await win.happyDOM.close();
});
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 2));

function open(show = talker()) {
  const inside = new Window();
  inside.document.body.innerHTML = '<input type="checkbox" id="on" checked /><div id="sounds"><input type="radio" value="fingers" /></div><button id="again"></button><button id="key"></button>';
  let far!: Far;
  Object.assign(inside, { plug: (f: Far) => (far = f), ResizeObserver: class { observe() {} } });
  const frame = Object.assign(new EventTarget(), { contentWindow: inside, style: {} });
  const heard: boolean[] = [];
  const turn = pocket(frame as never, show as never, (yes) => void heard.push(yes));
  const told: ToPopup[] = [];
  far.open((m) => told.push(m));
  const now = () => told.filter((m) => m.t === "now").at(-1) as Extract<ToPopup, { t: "now" }>;
  return { show, far, told, now, inside, frame, turn, heard: () => heard.at(-1) };
}

describe("the popup on the site", () => {
  test("the page is the chat: what it says is what's playing, and then it's the last one", () => {
    const { show, far, told, now } = open();
    show.say("hello", 6);
    expect(now().playing).toEqual([{ from: "this page", place: "code" }]);
    expect(far.kept).toBeNull();
    show.onBooked({ type: "end", stream: "hello", at: 20, how: "done", asked: false });
    expect(now().playing).toEqual([]);
    expect(far.kept!.events[0]!.at).toBe(0);
    expect(told.map((m) => m.t).filter((t) => t !== "now").filter((t, i, a) => t !== a[i - 1])).toEqual(["begin", "stroke", "kept"]);
  });

  test("the page's own mute undoes whatever shut it up", () => {
    const { show, far, turn, heard } = open();
    const full = show.volume;
    expect(heard()).toBe(true);
    for (const how of [{ on: false }, { skip: ["this page", "elsewhere"] }, { away: true }]) {
      far.change(how);
      expect([show.volume, heard()]).toEqual([0, false]);
      turn(true);
      expect([show.volume, heard()]).toEqual([full, true]);
    }
    expect(far.settings.skip).toEqual(["elsewhere"]);
    turn(false);
    expect([show.volume, heard(), far.settings.on]).toEqual([0, false, false]);
  });

  test("what you ask to hear again is heard, even if you're looking", async () => {
    const { show, far, now } = open();
    show.say("hello");
    show.onMood("over");
    far.change({ away: true });
    expect(show.volume).toBe(0);
    far.ask({ to: "player", t: "again", sound: "felt" });
    await settle();
    expect(now().again).toBe(true);
    expect(show.volume).toBeGreaterThan(0.5);
    show.onMood("over");
    expect(show.volume).toBe(0);
  });

  test("its volume is the page's, and off or not here is silence", () => {
    const { show, far } = open();
    const full = show.volume;
    expect(full).toBeCloseTo(1, 1);
    far.change({ volume: 0.3 });
    expect(show.volume).toBeLessThan(full * 0.5);
    far.change({ volume: 0.6, on: false });
    expect(show.volume).toBe(0);
    far.change({ on: true });
    expect(show.volume).toBe(full);
    far.change({ skip: ["this page"] });
    expect(show.volume).toBe(0);
  });

  test("off, it's told nothing. On again half way through, it's told what it missed", () => {
    const { show, far, told, now } = open();
    far.change({ on: false });
    told.length = 0;
    show.say("hello", 5);
    show.onNote({ type: "note", at: 1 } as Note);
    expect(told.every((m) => m.t === "now" && m.playing.length === 0)).toBe(true);
    far.change({ on: true });
    expect(told.find((m) => m.t === "sofar")!.events.length).toBe(5);
    expect(now().playing.length).toBe(1);
  });

  test("play the last one again: the same words, and it isn't the page talking", async () => {
    const { show, far, now } = open();
    show.say("poem");
    far.ask({ to: "player", t: "again", sound: "raga" });
    await settle();
    expect(show.played).toEqual(["poem", "poem"]);
    expect(show.sound).toBe("raga");
    expect(show.woken).toBe(1);
    expect(now()).toMatchObject({ again: true, playing: [] });
    far.ask({ to: "player", t: "hush" });
    expect(show.stopped).toBe(1);
    expect(now().again).toBe(false);
  });

  test("a sound picked while it's only showing: it starts again, out loud", async () => {
    const { show, far } = open();
    show.say("hello", 4);
    far.change({ sound: "fingers" });
    await settle();
    expect(show.sound).toBe("fingers");
    expect(show.played).toEqual(["hello", "hello"]);
    // And once it's out loud, it changes in the middle of a word.
    show.say("code", 4);
    far.change({ sound: "breath" });
    await settle();
    expect(show.played).toEqual(["hello", "hello", "code"]);
    expect(show.sound).toBe("breath");
  });

  test("a sound picked somewhere else on the page is picked in here too", () => {
    const { show, far } = open();
    let heard = 0;
    far.watch(() => heard++);
    show.sound = "raga";
    show.say("hello", 2);
    expect(far.settings.sound).toBe("raga");
    expect(heard).toBe(1);
  });

  test("told to leave the page alone, it forgets the last one", () => {
    const { show, far } = open();
    show.say("hello");
    expect(far.kept).not.toBeNull();
    far.change({ skip: ["this page"] });
    expect(far.kept).toBeNull();
  });

  test("told to leave the page alone in the middle of playing it again, it stops", async () => {
    const { show, far, now } = open();
    show.say("hello");
    far.ask({ to: "player", t: "again", sound: "felt" });
    await settle();
    expect(now().again).toBe(true);
    far.change({ skip: ["this page"] });
    expect(show.stopped).toBe(1);
    expect(now().again).toBe(false);
  });

  test("a click that asks for sound wakes the page inside the click, and turning it off doesn't", () => {
    const { show, inside } = open();
    const press = (sel: string): void => (inside.document.querySelector(sel) as unknown as HTMLElement).click();
    press("#on");
    expect(show.woken).toBe(0);
    press("#on");
    expect(show.woken).toBe(1);
    press("#sounds input");
    expect(show.woken).toBe(2);
  });

  test("the hooks the page already had still get called", () => {
    const show = talker();
    const seen: string[] = [];
    show.onBooked = (e) => seen.push(e.type);
    show.onNote = () => seen.push("note");
    show.onMood = (m) => seen.push(m);
    open(show);
    show.say("hello", 1);
    show.onNote({} as Note);
    expect(seen).toEqual(["idle", "playing", "begin", "note"]);
  });

  test("loaded late, loaded twice: plugged in once each", () => {
    const { frame, inside, far } = open();
    let n = 0;
    far.watch(() => n++);
    frame.dispatchEvent(new Event("load"));
    far.change({ volume: 0.5 });
    expect(n).toBe(1);
    (inside as any).plug = () => (n = 100);
    frame.dispatchEvent(new Event("load"));
    expect(n).toBe(100);
  });
});
