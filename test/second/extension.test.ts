import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "bun:test";
import { left, noise, QUIET } from "../../src/stage/manners";
import { build, SECRET, wait, world, write } from "../world";

let w: ReturnType<typeof world>;
beforeAll(build);
beforeEach(() => {
  jest.useFakeTimers();
  w = world();
  w.host.front = 1;
});
afterEach(async () => {
  jest.useRealTimers();
  await w.end();
});
const at = (win: any, id: string): any => win.document.getElementById(id);
const says = (popup: any): string => at(popup, "why").textContent;
/** Another tab. Chrome calls a tab audible for about two seconds after it stops. */
const tab = (on: boolean): void => {
  w.host.tabs.set(9, { audible: on, muted: false });
  w.host.onUpdated.tell(9, { audible: on });
};
const session = (): any => w.host.store.session;
/** What it remembers, besides which tabs were open first. */
const rest = (): object => {
  const { before: _, ...all } = session();
  return all;
};
const pick = (popup: any, name: string): void => {
  const label = [...popup.document.querySelectorAll("#voices label")].find((l: any) => l.textContent === name) as any;
  const input = label.querySelector("input");
  input.checked = true;
  input.dispatchEvent(new popup.Event("change"));
};

describe("2. calls", () => {
  test("twenty seconds in, it stays out while you talk, even if the worker's been killed twice", async () => {
    const page = w.start("content", "page-entry", 1);
    tab(true);
    await wait(20_000);
    w.sleep();
    await wait(100);
    w.host.openBackground!();
    tab(false);
    await wait(100);
    w.sleep();
    const writing = write(page, SECRET.repeat(20));
    await wait(12_000);
    expect(w.notes()).toEqual([]);
    await writing;
  });
  test("the first thing they say is hello, and then you talk", async () => {
    const page = w.start("content", "page-entry", 1);
    tab(true);
    await wait(4000); // two seconds of them, and chrome's two
    tab(false);
    const writing = write(page, SECRET.repeat(20));
    await wait(12_000);
    try { expect(w.notes()).toEqual([]); } finally { await writing; }
  });
  test("a call that starts as the player is opening is still a call", async () => {
    // The background's answer is on its way while the sound opens. About 20 ms of real Chrome; 100 here.
    const make = w.host.make.bind(w.host);
    w.host.make = (kind, t) => {
      const api = make(kind, t);
      if (kind !== "player") return api;
      const ask = api.runtime.sendMessage;
      api.runtime.sendMessage = async (m: any) => {
        const r = await ask(m);
        if (m.t === "hello") {
          setTimeout(() => tab(true), 10);
          await new Promise((ok) => setTimeout(ok, 100));
        }
        return r;
      };
      return api;
    };
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(12));
    await wait(6000);
    expect(session().others.on).toBe(true);
    try { expect(w.notes().length).toBeLessThan(5); } finally { await writing; }
  });
});

test("a chat app that pings every four minutes doesn't silence the afternoon", () => {
  let n = QUIET;
  let silent = 0;
  const HOURS = 4 * 3600;
  for (let t = 0; t < HOURS; t += 240) {
    n = noise(noise(n, true, t), false, t + 3); // a second of ping and chrome's two
    silent += 3 + Math.min(237, left(n, t + 3));
  }
  expect(silent / HOURS).toBeLessThan(0.05);
});
test("the clock put back an hour isn't an hour of silence", () => {
  const n = noise(noise(QUIET, true, 100_000), false, 100_001);
  expect(left(n, 100_002 - 3600)).toBeLessThan(600);
});

describe("4 and 5. the popup", () => {
  test("it says why it's silent: the volume, another tab", async () => {
    w.host.store.local.volume = 0;
    const popup = w.start("popup", "popup");
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(8));
    await wait(1500);
    expect(says(popup)).toBe("the volume is at zero.");
    tab(true);
    await wait(300);
    expect(says(popup)).toBe("quiet, because another tab is playing or just was.");
    await writing;
  });
  test("and stops saying so when it's playing again", async () => {
    const popup = w.start("popup", "popup");
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(20));
    await wait(1500);
    tab(true);
    await wait(1000);
    tab(false);
    await wait(6000);
    const n = w.notes().length;
    await wait(3000);
    expect(w.notes().length).toBeGreaterThan(n + 5); // it is playing
    try { expect(says(popup)).toBe(""); } finally { await writing; }
  });
  test("muted says nothing: the box is ticked, and that's the reason", async () => {
    w.host.store.local.on = false;
    w.host.store.local.volume = 0;
    const popup = w.start("popup", "popup");
    await wait(300);
    expect(at(popup, "mute").checked).toBe(true);
    expect(says(popup)).toBe("");
    expect(w.players()).toBe(0);
  });

  /** Chrome takes the focus off the page the moment the popup opens. Its script runs a moment later. */
  const openOver = async (page: any): Promise<any> => {
    page.document.hasFocus = () => false;
    page.dispatchEvent(new page.Event("blur"));
    await wait(150);
    return w.start("popup", "popup");
  };
  test("opening the popup doesn't send the music into the next room", async () => {
    const page = w.start("content", "page-entry", 1);
    const writing = write(page, SECRET.repeat(12));
    await wait(2000);
    await openOver(page);
    await wait(5000);
    try { expect([...w.scenes.values()].at(-1)!.near).toBeGreaterThan(0.9); } finally { await writing; }
  });
  test("open over some other page, the chat's still in the next room, and still playing", async () => {
    w.host.front = 5;
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(16));
    await wait(3000);
    w.start("popup", "popup");
    await wait(3000);
    const n = w.notes().length;
    await wait(3000);
    expect(w.notes().length).toBeGreaterThan(n + 3);
    try { expect([...w.scenes.values()].at(-1)!.near).toBeLessThan(0.1); } finally { await writing; }
  });
  test("closed by pressing on something else, the chat goes to the next room after all", async () => {
    const page = w.start("content", "page-entry", 1);
    const writing = write(page, SECRET.repeat(16));
    await wait(2000);
    await openOver(page);
    await wait(2000);
    w.host.drop("popup");
    await wait(6000);
    try { expect([...w.scenes.values()].at(-1)!.near).toBeLessThan(0.1); } finally { await writing; }
  });
  test("open since before Chrome closed the player: it notices the next one", async () => {
    const page = w.start("content", "page-entry", 1);
    const popup = w.start("popup", "popup");
    await wait(1000);
    w.closePlayer(); // half a minute of thinking and no sound
    await wait(500);
    const writing = write(page, SECRET.repeat(8));
    await wait(3000);
    expect(w.notes().length).toBeGreaterThan(5);
    tab(true);
    await wait(300);
    try { expect(says(popup)).toContain("another tab"); } finally { await writing; }
  });
  test("a voice picked with no sound allowed says so", async () => {
    w.opts.blocked = true;
    const popup = w.start("popup", "popup");
    await wait(300);
    pick(popup, "piano");
    await wait(3000);
    expect(says(popup)).toBe("the browser isn't letting any sound out.");
  });
  test("what's ticked is what's kept: voice, sites, mute, over", async () => {
    const popup = w.start("popup", "popup") as any;
    await wait(300);
    const names = (id: string): string[] => [...at(popup, id).querySelectorAll("label")].map((l: any) => l.textContent);
    expect(names("voices")).toEqual(["orchestra", "kalimba", "piano", "acoustic guitar", "bass", "harp", "sitar"]);
    expect(names("sites")).toEqual(["claude.ai", "chatgpt.com", "gemini.google.com", "chat.deepseek.com", "grok.com", "perplexity.ai", "chat.mistral.ai", "t3.chat", "chatjimmy.ai"]);
    expect(at(popup, "voices").querySelectorAll("input")[0].checked).toBe(true);
    expect([...at(popup, "sites").querySelectorAll("input")].every((i: any) => i.checked)).toBe(true);
    expect(at(popup, "shortcut").textContent).toBe("⌥⇧M");
    const press = (input: any): void => {
      input.checked = !input.checked;
      input.dispatchEvent(new popup.Event("change"));
    };
    press(at(popup, "sites").querySelectorAll("input")[1]);
    press(at(popup, "over"));
    press(at(popup, "mute"));
    await wait(50);
    expect(w.host.store.local).toMatchObject({ skip: ["chatgpt"], over: true, on: false });
    press(at(popup, "sites").querySelectorAll("input")[1]);
    press(at(popup, "mute"));
    await wait(50);
    expect(w.host.store.local).toMatchObject({ skip: [], over: true, on: true });
  });
});

describe("a tab from before the extension", () => {
  /** Two tabs are open, and it's installed. */
  const installed = async (): Promise<void> => {
    w.host.tabs.set(1, { audible: false, muted: false });
    w.host.tabs.set(2, { audible: false, muted: false });
    w.sleep();
    w.host.store.session = {};
    w.start("background", "background");
    await wait(20);
  };
  test("says to reload it, until it is", async () => {
    await installed();
    expect(session().before).toEqual([1, 2]);
    let popup = w.start("popup", "popup");
    await wait(300);
    expect(says(popup)).toBe("this tab was open before the extension was. if it's a chat, reload it.");
    w.host.drop("popup");
    w.host.onUpdated.tell(1, { status: "loading" });
    await wait(20);
    popup = w.start("popup", "popup");
    await wait(300);
    expect(says(popup)).toBe("");
    expect(session().before).toEqual([2]);
  });
  test("not if we're in there after all", async () => {
    await installed();
    w.start("content", "page-entry", 1);
    const popup = w.start("popup", "popup");
    await wait(300);
    expect(says(popup)).toBe("");
  });
});

describe("6. a private window", () => {
  test("leaves nothing, whether the reply finishes or the tab's closed half way", async () => {
    w.host.hidden.add(1);
    const page = w.start("content", "page-entry", 1);
    await write(page, SECRET.repeat(2));
    await wait(9000);
    expect(rest()).toEqual({});
    await write(page, SECRET.repeat(2), false);
    page.dispatchEvent(new page.Event("pagehide"));
    await wait(10);
    w.host.drop("content", 1);
    await wait(9000);
    expect(rest()).toEqual({});
  });
  test("or it crashes, and can't say goodbye", async () => {
    w.host.hidden.add(1);
    await write(w.start("content", "page-entry", 1), SECRET.repeat(3), false);
    w.host.drop("content", 1);
    await wait(12_000);
    expect(rest()).toEqual({}); // a tally, with the time it last played
  });
});

test("what it remembers until the browser closes: how much it's played, when another tab last made a sound, which tabs were here first", async () => {
  await write(w.start("content", "page-entry", 1), SECRET);
  await wait(9000);
  tab(true);
  await wait(100);
  expect(Object.keys(session()).sort()).toEqual(["before", "others", "tally"]);
  expect(Object.keys(session().tally).sort()).toEqual(["counted", "lastSound", "lately", "today"]);
});
