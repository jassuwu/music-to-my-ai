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
const says = (popup: any): string => at(popup, "state").textContent;
/** Another tab. Chrome calls a tab audible for about two seconds after it stops. */
const tab = (on: boolean): void => {
  w.host.tabs.set(9, { audible: on, muted: false });
  w.host.onUpdated.tell(9, { audible: on });
};
const session = (): any => w.host.store.session;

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
  test("just installed: picking a sound makes one", async () => {
    const popup = w.start("popup", "popup");
    await wait(300);
    const other = [...popup.document.querySelectorAll("#sounds input")][1] as any;
    other.checked = true;
    other.dispatchEvent(new popup.Event("change"));
    await wait(2000);
    expect(w.notes().length).toBeGreaterThan(3);
    expect(says(popup)).toBe("a made-up one, so you can hear it.");
  });
  test("it says why it's silent: you're looking at it, the volume, another tab", async () => {
    w.host.store.local.volume = 0;
    const popup = w.start("popup", "popup");
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(8));
    await wait(1500);
    expect(says(popup)).toContain("the volume's at nothing");
    tab(true);
    await wait(300);
    expect(says(popup)).toContain("another tab has the floor");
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
    try { expect(says(popup)).toBe("claude is talking."); } finally { await writing; }
  });

  /** Chrome takes the focus off the page the moment the popup opens. Its script runs a moment later. */
  const openOver = async (page: any): Promise<any> => {
    page.document.hasFocus = () => false;
    page.dispatchEvent(new page.Event("blur"));
    await wait(150);
    return w.start("popup", "popup");
  };
  test("'only when you're looking at something else': opening the popup isn't looking at something else", async () => {
    w.host.store.local.away = true;
    const page = w.start("content", "page-entry", 1);
    const writing = write(page, SECRET.repeat(12));
    await wait(2000);
    expect(w.notes()).toEqual([]);
    await openOver(page);
    await wait(5000);
    try { expect(w.notes()).toEqual([]); } finally { await writing; }
  });
  test("opening the popup doesn't send the music into the next room", async () => {
    const page = w.start("content", "page-entry", 1);
    const writing = write(page, SECRET.repeat(12));
    await wait(2000);
    await openOver(page);
    await wait(5000);
    try { expect([...w.scenes.values()].at(-1)!.near).toBeGreaterThan(0.9); } finally { await writing; }
  });
  test("open over some other page, the chat's still in the next room, and still playing", async () => {
    w.host.store.local.away = true;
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
  test("open since before Chrome closed the player: it notices the next reply", async () => {
    const page = w.start("content", "page-entry", 1);
    const popup = w.start("popup", "popup");
    await wait(1000);
    w.closePlayer(); // half a minute of thinking and no sound
    await wait(500);
    const writing = write(page, SECRET.repeat(6));
    await wait(3000);
    expect(w.notes().length).toBeGreaterThan(5);
    try { expect(says(popup)).toBe("claude is talking."); } finally { await writing; }
  });
  test("'play again' with no sound allowed says so", async () => {
    await write(w.start("content", "page-entry", 1), SECRET);
    await wait(9000);
    w.closePlayer();
    await wait(100);
    w.opts.blocked = true;
    const popup = w.start("popup", "popup");
    await wait(300);
    at(popup, "again").click();
    await wait(5000);
    expect(says(popup)).toContain("isn't letting any sound out");
  });
  test("a reply that waited on a tool for four minutes isn't a four minute file", async () => {
    const page = w.start("content", "page-entry", 1);
    await write(page, SECRET, false);
    await wait(4 * 60_000);
    page.document.querySelector("[data-is-streaming] p")!.append("done. ");
    await wait(50);
    page.document.querySelector("[data-is-streaming]")!.setAttribute("data-is-streaming", "false");
    await wait(500);
    // What "save it" renders: popup.ts, `until`. 48 kHz, stereo, 24 bit. "play again" skips the wait; this doesn't.
    const megabytes = ((w.kept()!.events.at(-1).at + 7) * 48000 * 6) / 1e6;
    expect(megabytes).toBeLessThan(20);
  }, 60_000);
});

describe("6. a private window", () => {
  test("leaves nothing, whether the reply finishes or the tab's closed half way", async () => {
    w.host.hidden.add(1);
    const page = w.start("content", "page-entry", 1);
    await write(page, SECRET.repeat(2));
    await wait(9000);
    expect(session()).toEqual({});
    await write(page, SECRET.repeat(2), false);
    page.dispatchEvent(new page.Event("pagehide"));
    await wait(10);
    w.host.drop("content", 1);
    await wait(9000);
    expect(session()).toEqual({});
  });
  test("or it crashes, and can't say goodbye", async () => {
    w.host.hidden.add(1);
    await write(w.start("content", "page-entry", 1), SECRET.repeat(3), false);
    w.host.drop("content", 1);
    await wait(12_000);
    expect(session()).toEqual({}); // a tally, with the time it last played
  });
});

test("the policy names everything it keeps", async () => {
  const policy = await Bun.file("site/privacy.html").text();
  await write(w.start("content", "page-entry", 1), SECRET);
  await wait(9000);
  tab(true);
  await wait(100);
  const says: Record<string, string> = { kept: "the rhythm of the last reply", tally: "how many minutes it has played", others: "when another tab last made a sound" };
  for (const what of Object.keys(session())) expect(policy).toContain(says[what]!);
  expect(Object.keys(session()).sort()).toEqual(Object.keys(says).sort());
});
