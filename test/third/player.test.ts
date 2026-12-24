import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "bun:test";
import { build, SECRET, wait, world, write } from "../world";

/** The example you get for picking a voice, and a player that's only just opening. */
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

const says = (p: any): string => p.document.getElementById("why").textContent;
const pick = (popup: any, name: string): void => {
  const label = [...popup.document.querySelectorAll("#voices label")].find((l: any) => l.textContent === name) as any;
  const input = label.querySelector("input");
  input.checked = true;
  input.dispatchEvent(new popup.Event("change"));
};
/** `write` turns the clock as well, so go by the clock. */
const pass = async (ms: number): Promise<void> => {
  for (const end = performance.now() + ms; performance.now() < end; ) await wait(5);
};
/** Some other tab: a call, a song. */
const tab = (on: boolean): void => {
  w.host.tabs.set(9, { audible: on, muted: false });
  w.host.onUpdated.tell(9, { audible: on });
};
const heard = (): string[] => [...new Set(w.notes().map((n) => n.stream))];
const popup = async (): Promise<any> => {
  const p = w.start("popup", "popup");
  await pass(500);
  return p;
};

describe("picking a voice", () => {
  test("plays about four seconds of it, and that's all", async () => {
    pick(await popup(), "harp");
    await pass(12_000);
    const times = w.notes().map((n) => n.at);
    expect(times.length).toBeGreaterThan(8);
    expect(Math.max(...times) - Math.min(...times)).toBeGreaterThan(3);
    expect(Math.max(...times) - Math.min(...times)).toBeLessThan(5);
  });
  test("a call starts: it stops", async () => {
    pick(await popup(), "harp");
    await pass(1500);
    expect(w.notes().length).toBeGreaterThan(2);
    tab(true);
    await pass(700);
    w.reset();
    await pass(3000);
    expect(w.notes()).toHaveLength(0);
  });
  // The floor's already taken when they speak again, so `outside` has nothing new to say.
  test("while they're waiting for you to answer: it plays, because you asked, and stops when they speak", async () => {
    tab(true);
    await pass(20_000);
    tab(false);
    await pass(1000);
    pick(await popup(), "harp");
    await pass(1500);
    expect(w.notes().length).toBeGreaterThan(2);
    tab(true);
    await pass(700);
    w.reset();
    await pass(3000);
    expect(w.notes()).toHaveLength(0);
  });
  test("two in a hurry: only the second goes on", async () => {
    const p = await popup();
    pick(p, "harp");
    pick(p, "sitar");
    await pass(1500);
    w.reset();
    await pass(1500);
    expect(heard()).toHaveLength(1);
  });
  test("a real reply starts: that's what's heard", async () => {
    pick(await popup(), "harp");
    await pass(1000);
    const [old] = heard();
    const writing = write(w.start("content", "page-entry", 2), SECRET.repeat(8));
    await pass(1500);
    w.reset();
    await pass(2500);
    const now = heard();
    await writing;
    expect(now).toHaveLength(1);
    expect(now).not.toContain(old!);
  });
  test("a reply's already playing: it goes on, in the new voice", async () => {
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(8));
    const p = await popup();
    await pass(1000);
    const [reply] = heard();
    pick(p, "bass");
    await pass(700);
    w.reset();
    await pass(2000);
    const now = heard();
    const low = Math.max(...w.notes().map((n) => (n as { midi: number }).midi));
    await writing;
    expect(now).toEqual([reply!]);
    // The bass's walk tops out at 71. The kalimba's bottom is 69, less an octave for a big one.
    expect(low).toBeLessThanOrEqual(71);
  });
});

describe("a player that's only just opening", () => {
  // What you'd open the popup to ask. `open` takes in `brief.others` and tells nobody.
  for (const [what, talking] of [["songs on in another tab", true], ["a call, and it's your turn to talk", false]] as const)
    test(`${what}: the popup says why it's quiet`, async () => {
      w.start("content", "page-entry", 1);
      await pass(100);
      tab(true);
      await pass(60_000);
      if (!talking) tab(false);
      await pass(5000);
      const p = w.start("popup", "popup");
      await pass(3000);
      expect(says(p)).toContain("another tab");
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
  test("the volume goes to nothing: nothing it is", async () => expect((await changed({ volume: 0 })).volume).toBe(0));
  test("'play over other tabs' is ticked: it plays", async () => expect((await changed({ over: true }, () => tab(true))).notes).toBeGreaterThan(5));
});
