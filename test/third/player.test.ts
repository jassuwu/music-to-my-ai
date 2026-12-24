import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "bun:test";
import { build, SECRET, wait, world, write } from "../world";

/**
 * Who's looking at what, "play again", and what the popup says about it.
 * `test.failing` is something that should hold and doesn't yet.
 */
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
const says = (p: any): string => at(p, "state").textContent;
/** `write` turns the clock as well, so go by the clock. */
const pass = async (ms: number): Promise<void> => {
  for (const end = performance.now() + ms; performance.now() < end; ) await wait(5);
};
/** Some other tab: a call, a song. */
const tab = (on: boolean): void => {
  w.host.tabs.set(9, { audible: on, muted: false });
  w.host.onUpdated.tell(9, { audible: on });
};
const blur = (page: any): void => {
  page.document.hasFocus = () => false;
  page.dispatchEvent(new page.Event("blur"));
};
const heard = (): string[] => [...new Set(w.notes().map((n) => n.stream))];
const WAITING = "waiting for claude to say something.";

describe("only when i'm looking at something else", () => {
  beforeEach(() => void (w.host.store.local.away = true));

  /** You're reading along, and you open the popup. It says which tab it's over `late` ms after the page lost the keyboard. */
  async function popup(late: number): Promise<number> {
    const page = w.start("content", "page-entry", 1);
    const writing = write(page, SECRET.repeat(16));
    await pass(2000);
    blur(page);
    await pass(late);
    w.start("popup", "popup");
    await pass(3000);
    const n = w.notes().length;
    await writing;
    return n;
  }
  for (const late of [0, 150, 700]) test(`the popup is ${late} ms behind the page: nothing's played`, async () => expect(await popup(late)).toBe(0));
  // A cold popup on a busy Mac. Leaving is believed after 800 ms, whoever left.
  test.failing("the popup is two and a half seconds behind the page: nothing's played", async () => expect(await popup(2500)).toBe(0));

  /** Two chats in two windows, both writing. */
  function two() {
    const a: any = w.start("content", "page-entry", 1);
    const b: any = w.start("content", "page-entry", 2);
    const go = (n: number): void => {
      w.host.front = n;
      for (const [i, p] of [[1, a], [2, b]] as const) {
        p.document.hasFocus = () => n === i;
        p.document.dispatchEvent(new p.Event("visibilitychange"));
        p.dispatchEvent(new p.Event(n === i ? "focus" : "blur"));
      }
    };
    /** Neither has finished, or one of them being quiet would mean nothing. */
    const both = (): boolean => [a, b].every((p) => p.document.querySelector("[data-is-streaming]").getAttribute("data-is-streaming") === "true");
    return { a, go, both, writing: Promise.all([write(a, SECRET.repeat(14)), write(b, SECRET.repeat(14))]) };
  }
  test("two chats, flicked between: once you've settled, it's only ever the other one", async () => {
    const { go, both, writing } = two();
    await pass(3000);
    const other = heard();
    for (let i = 0; i < 10; i++) {
      go(i % 2 ? 1 : 2);
      await pass(400);
    }
    go(2);
    await pass(1500);
    w.reset();
    await pass(3000);
    const now = heard();
    expect(both()).toBe(true);
    await writing;
    expect([other.length, now.length]).toEqual([1, 1]);
    expect(now).not.toEqual(other);
  });
  test("two chats, and the popup over one: it's still only the other", async () => {
    const { a, both, writing } = two();
    await pass(3000);
    const other = heard();
    blur(a);
    w.start("popup", "popup");
    await pass(1500);
    w.reset();
    await pass(4000);
    const now = heard();
    expect(both()).toBe(true);
    await writing;
    expect(other).toHaveLength(1);
    expect(now).toEqual(other);
  });

  // The line goes by the last note being 2.5 s old. A tired nylon can be that quiet while it plays. Fresh, it never is.
  test.failing("nylon in the next room, thinking, an hour and a half into the day: it never says you're looking at it", async () => {
    w.host.store.local.sound = "nylon";
    const now = Date.now() / 1000;
    w.host.store.session.tally = { lately: 900, today: 6000, counted: now, lastSound: now };
    w.host.front = 5;
    const p = w.start("popup", "popup");
    await pass(300);
    const page = w.start("content", "page-entry", 1);
    const m = page.document.createElement("div");
    m.setAttribute("data-is-streaming", "true");
    m.innerHTML = '<div data-testid="thinking-block"><p></p></div>';
    page.document.body.append(m);
    let wrong = 0;
    for (let i = 0; i < 900; i++) {
      m.querySelector("p")!.append(i % 14 === 13 ? "end. " : "word ");
      await wait(60);
      if (says(p).includes("looking at it")) wrong++;
    }
    expect(w.notes().length).toBeGreaterThan(10);
    expect(wrong).toBe(0);
  }, 60_000);
});

describe("play again", () => {
  const reply = async (n: number): Promise<void> => {
    await write(w.start("content", "page-entry", 1), SECRET.repeat(n));
    await pass(4000);
  };

  test("a call starts: it stops", async () => {
    await reply(12);
    const p = w.start("popup", "popup");
    await pass(500);
    at(p, "again").click();
    await pass(1500);
    expect(w.notes().length).toBeGreaterThan(3);
    tab(true);
    await pass(700);
    w.reset();
    await pass(3000);
    expect(w.notes()).toHaveLength(0);
  });
  // A call you're doing the talking in. The floor's already taken when it speaks again, so `outside` has nothing new to say.
  test.failing("pressed while they're waiting for you to answer: it stops when they speak", async () => {
    await reply(12);
    tab(true);
    await pass(20_000);
    tab(false);
    await pass(1000);
    const p = w.start("popup", "popup");
    await pass(500);
    at(p, "again").click();
    await pass(1500);
    tab(true);
    await pass(700);
    w.reset();
    await pass(3000);
    expect(w.notes()).toHaveLength(0);
  });
  test.failing("what it says while it plays isn't that it's not playing", async () => {
    await reply(12);
    tab(true);
    await pass(20_000);
    tab(false);
    await pass(1000);
    const p = w.start("popup", "popup");
    await pass(500);
    w.reset();
    at(p, "again").click();
    await pass(1500);
    expect(w.notes().length).toBeGreaterThan(3);
    expect(says(p)).not.toContain("not playing");
  });

  test("the browser says no, then yes: the second press plays, and the line goes back to waiting", async () => {
    await reply(3);
    w.closePlayer();
    await pass(100);
    w.opts.blocked = true;
    const p = w.start("popup", "popup");
    await pass(500);
    at(p, "again").click();
    await pass(2500);
    expect(says(p)).toContain("isn't letting any sound out");
    w.opts.blocked = false;
    w.reset();
    at(p, "again").click();
    await pass(1500);
    expect(w.notes().length).toBeGreaterThan(3);
    expect(says(p)).toBe("the last one, again.");
    await pass(20_000);
    expect(says(p)).toBe(WAITING);
  });

  test("pressed twice in a hurry: one of it, and stop stops it", async () => {
    await reply(8);
    const p = w.start("popup", "popup");
    await pass(500);
    w.reset();
    at(p, "again").click();
    at(p, "again").click();
    await pass(2500);
    // The first may have got a note out. It doesn't get to go on.
    const [last] = w.notes().slice(-1);
    w.reset();
    await pass(1500);
    expect(heard()).toEqual([last!.stream]);
    at(p, "again").click();
    await pass(700);
    w.reset();
    await pass(2000);
    expect(w.notes()).toHaveLength(0);
    expect(says(p)).toBe(WAITING);
  });

  test("a real reply starts: that's what's heard", async () => {
    await reply(8);
    const p = w.start("popup", "popup");
    await pass(500);
    at(p, "again").click();
    await pass(1500);
    const [old] = heard().slice(-1);
    const writing = write(w.start("content", "page-entry", 2), SECRET.repeat(8));
    await pass(1500);
    w.reset();
    await pass(2500);
    const now = heard();
    const line = says(p);
    await writing;
    expect(now).toHaveLength(1);
    expect(now).not.toContain(old!);
    expect(line).toBe("claude is talking.");
  });

  test("one whose player was closed half way: from nought, forwards, no long waits", async () => {
    const page = w.start("content", "page-entry", 1);
    const m = page.document.createElement("div");
    m.setAttribute("data-is-streaming", "true");
    m.append(page.document.createElement("p"));
    page.document.body.append(m);
    const type = async (text: string): Promise<void> => {
      for (const word of text.split(/(?<= )/)) {
        m.firstElementChild!.append(word);
        await wait(40);
      }
    };
    await type(SECRET.repeat(3));
    // It goes off to run something for a while, and Chrome closes the player.
    await pass(8000);
    w.closePlayer();
    await pass(45_000);
    await type(SECRET.repeat(3));
    m.setAttribute("data-is-streaming", "false");
    await pass(5000);
    const times = w.kept()!.events.map((e) => e.at as number);
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    expect(w.kept()!.events.length).toBeGreaterThan(40);
    expect(times[0]).toBe(0);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(1.2001);
  });
});

describe("a player that's only just opening", () => {
  // What you'd open the popup to ask. `open` takes in `brief.others` and tells nobody.
  for (const [what, talking] of [["songs on in another tab", true], ["a call, and it's your turn to talk", false]] as const)
    test.failing(`${what}: the popup says why it's quiet, and offers to play anyway`, async () => {
      w.start("content", "page-entry", 1);
      await pass(100);
      tab(true);
      await pass(60_000);
      if (!talking) tab(false);
      await pass(5000);
      const p = w.start("popup", "popup");
      await pass(3000);
      expect(says(p)).toContain("another tab has the floor");
      expect(at(p, "over-row").hidden).toBe(false);
    });

  /** The sound takes a fifth of a second to open, as it does. Something's changed in the popup meanwhile. */
  async function changed(what: object, before = (): void => {}): Promise<{ notes: number; volume: number }> {
    const make = w.host.make.bind(w.host);
    w.host.make = (kind, t) => {
      const api = make(kind, t);
      if (kind !== "player") return api;
      const ask = api.runtime.sendMessage;
      api.runtime.sendMessage = async (m: any) => {
        const answer = await ask(m);
        if (m.t === "hello") await new Promise((ok) => setTimeout(ok, 200));
        return answer;
      };
      return api;
    };
    const page = w.start("content", "page-entry", 1);
    await pass(100);
    before();
    const writing = write(page, SECRET.repeat(12));
    await pass(100);
    await w.host.make("popup").storage.local.set(what);
    await pass(1500);
    w.reset();
    await pass(3000);
    const is = { notes: w.notes().length, volume: w.volume() };
    await writing;
    return is;
  }
  test("nothing changed: it plays", async () => {
    const { notes, volume } = await changed({});
    expect(notes).toBeGreaterThan(5);
    expect(volume).toBeGreaterThan(0.5);
  });
  // The briefing was written before the change and is read after it.
  test.failing("the volume goes to nothing: nothing it is", async () => expect((await changed({ volume: 0 })).volume).toBe(0));
  test.failing("'only when i'm looking at something else' is ticked: it stops", async () => expect((await changed({ away: true })).notes).toBe(0));
  test.failing("'play over other tabs' is ticked: it plays", async () => expect((await changed({ over: true }, () => tab(true))).notes).toBeGreaterThan(5));
});
