import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "bun:test";
import { build, SECRET, wait, world, write } from "./world";

let w: ReturnType<typeof world>;
beforeAll(build);
beforeEach(() => void jest.useFakeTimers());
afterEach(async () => {
  jest.useRealTimers();
  await w.end();
});

describe("the extension, put together", () => {
  test("a reply becomes notes, and not one word of it leaves the tab", async () => {
    w = world();
    w.host.front = 1;
    await write(w.start("content", "page-entry", 1), SECRET + SECRET);
    await wait(500);
    expect(w.notes().length).toBeGreaterThan(8);
    expect(w.loudest()).toBeGreaterThan(0.001);
    const said = JSON.stringify(w.sent).toLowerCase();
    for (const word of SECRET.toLowerCase().match(/[a-z]{4,}/g)!) expect(said).not.toContain(word);
    // The kept copy too.
    expect(JSON.stringify(w.host.store).toLowerCase()).not.toContain("lighthouse");
    expect((w.host.store.session.kept as any).events.at(-1)).toMatchObject({ type: "end", how: "done", asked: true });
  });

  test("another tab pings and it stops; then it waits a moment, and comes back in", async () => {
    w = world();
    w.host.front = 1;
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(16));
    await wait(1200);
    expect(w.notes().length).toBeGreaterThan(3);
    w.host.tabs.set(9, { audible: true, muted: false });
    w.host.onUpdated.tell(9, { audible: true });
    await wait(700);
    w.reset();
    await wait(600);
    expect(w.notes()).toEqual([]);
    w.host.tabs.set(9, { audible: false, muted: false });
    w.host.onUpdated.tell(9, { audible: false });
    await wait(1000);
    expect(w.notes()).toEqual([]);
    await wait(5000);
    expect(w.notes().length).toBeGreaterThan(0);
    await writing;
  }, 20000);

  test("on a call, it keeps out of it the whole time you're the one talking", async () => {
    w = world();
    w.host.front = 1;
    const other = (audible: boolean): void => {
      w.host.tabs.set(9, { audible, muted: false });
      w.host.onUpdated.tell(9, { audible });
    };
    // Nobody's here to notice the call yet: no reply, no player.
    w.start("background", "background");
    other(true);
    await wait(12_000);
    other(false);
    await wait(8000);
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(40));
    await wait(25_000);
    expect(w.notes()).toEqual([]);
    w.host.drop("content", 1);
    await writing;
  }, 60000);

  test("a private window leaves nothing behind, not even how long it went on", async () => {
    w = world();
    w.host.front = 1;
    w.host.hidden.add(1);
    await write(w.start("content", "page-entry", 1), SECRET);
    await wait(12_000);
    expect(w.notes().length).toBeGreaterThan(3);
    expect(w.host.store.session.kept ?? null).toBeNull();
    expect(w.host.store.session.tally ?? null).toBeNull();
  }, 20000);

  test("just installed, nothing played yet: picking a sound still makes one", async () => {
    w = world();
    w.host.front = 1;
    const popup = w.start("popup", "popup") as any;
    await wait(300);
    const pick = [...popup.document.querySelectorAll("#sounds input")][1] as any;
    pick.checked = true;
    pick.dispatchEvent(new popup.Event("change"));
    await wait(6000);
    expect(w.notes().length).toBeGreaterThan(5);
    // It was never a reply, so there's nothing to keep.
    await wait(4000);
    expect(w.host.store.session.kept ?? null).toBeNull();
  }, 20000);

  test("the shortcut means now", async () => {
    w = world();
    w.host.front = 1;
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(2));
    await wait(900);
    w.host.onCommand.tell("toggle");
    await wait(300);
    w.reset();
    await wait(400);
    expect(w.notes()).toEqual([]);
    expect(w.volume()).toBe(0);
    expect(w.host.badge).toBe("off");
    await writing;
  });

  test("off means it doesn't even open", async () => {
    w = world();
    w.host.front = 1;
    w.host.store.local.on = false;
    await write(w.start("content", "page-entry", 1), SECRET);
    expect([...w.host.contexts].some((c) => c.kind === "player")).toBe(false);
  });

  test("a tab closed mid-sentence doesn't leave the player waiting", async () => {
    w = world();
    w.host.front = 1;
    await write(w.start("content", "page-entry", 1), SECRET, false);
    w.host.drop("content", 1);
    await wait(300);
    expect((w.host.store.session.kept as any).events.at(-1)).toMatchObject({ type: "end", how: "lost" });
  });

  test("two tabs, one player, one piece", async () => {
    w = world();
    w.host.front = 1;
    await Promise.all([write(w.start("content", "page-entry", 1), SECRET), write(w.start("content", "page-entry", 2), SECRET)]);
    await wait(200);
    expect([...w.host.contexts].filter((c) => c.kind === "player")).toHaveLength(1);
    expect(new Set(w.notes().map((n) => n.stream)).size).toBe(2);
    const [a = 0, b = 0] = [...w.scenes.values()].map((x) => x.near);
    expect(Math.abs(a - b)).toBeGreaterThan(0.5);
  });
});

describe("a day in chrome", () => {
  test("closed for being quiet during a long tool call, it comes back knowing how the reply began", async () => {
    w = world();
    w.host.front = 1;
    const page = w.start("content", "page-entry", 1);
    await wait(20);
    await write(page, SECRET, false);
    await wait(500);
    w.closePlayer();
    await wait(60_000);
    w.reset();
    const p = page.document.querySelector("[data-is-streaming] p")!;
    for (const word of SECRET.split(/(?<= )/)) {
      p.append(word);
      await wait(40);
    }
    page.document.querySelector("[data-is-streaming]")!.setAttribute("data-is-streaming", "false");
    await wait(500);
    expect(w.players()).toBe(1);
    expect(w.notes().length).toBeGreaterThan(5);
    const { from, events } = w.kept()!;
    expect(from).toBe("claude");
    expect(events[0].type).toBe("begin");
    // All of it, both sides of the gap. The gap was the model's, so it isn't kept.
    expect(events.reduce((n, e) => n + (e.chars ?? 0), 0)).toBe(SECRET.length * 2);
    expect(events.at(-1).at).toBeLessThan(10);
  });

  test("the line to the player goes dead mid-reply: it's picked up again, and remembered as one reply", async () => {
    w = world();
    w.host.front = 1;
    const page = w.start("content", "page-entry", 1);
    await wait(20);
    const writing = write(page, SECRET.repeat(4));
    await wait(1200);
    w.host.cut(1);
    await wait(300);
    w.reset();
    await writing;
    await wait(600);
    expect(w.notes().length).toBeGreaterThan(5);
    expect(w.players()).toBe(1);
    const { events } = w.kept()!;
    expect(events.filter((e) => e.type === "begin").length).toBe(1);
    expect(events.at(-1)).toMatchObject({ type: "end", how: "done" });
    // Every character, across the join.
    expect(events.reduce((n, e) => n + (e.chars ?? 0), 0)).toBe(SECRET.repeat(4).length);
  });

  test("the background asleep, it's woken, and doesn't try for a second player", async () => {
    w = world();
    w.host.front = 1;
    w.sleep();
    const page = w.start("content", "page-entry", 1);
    await write(page, SECRET);
    await wait(300);
    expect(w.notes().length).toBeGreaterThan(5);
    w.sleep();
    w.reset();
    const other = w.start("content", "page-entry", 2);
    await write(other, SECRET);
    await wait(300);
    expect(w.players()).toBe(1);
    expect(w.notes().length).toBeGreaterThan(5);
  });

  test("two tabs in the same instant, with the background asleep", async () => {
    w = world();
    w.host.front = 1;
    w.sleep();
    const a = w.start("content", "page-entry", 1);
    const b = w.start("content", "page-entry", 2);
    await wait(20);
    w.sleep();
    await Promise.all([write(a, SECRET), write(b, SECRET)]);
    await wait(300);
    expect(w.players()).toBe(1);
    expect(new Set(w.notes().map((n) => n.stream)).size).toBe(2);
  });

  test("updated under an open tab: that tab goes quiet, stops reading and throws nothing", async () => {
    w = world();
    w.host.front = 1;
    const page = w.start("content", "page-entry", 1);
    await write(page, SECRET, false);
    const trouble: unknown[] = [];
    const caught = (e: unknown): void => void trouble.push(e);
    process.on("unhandledRejection", caught);
    w.host.orphan(1);
    page.document.querySelector("[data-is-streaming] p")!.append("and more ");
    await wait(200);
    page.document.querySelector("[data-is-streaming]")!.setAttribute("data-is-streaming", "false");
    await write(page, SECRET);
    await wait(200);
    process.off("unhandledRejection", caught);
    expect(trouble).toEqual([]);
    expect(w.watching.has(1)).toBe(false);
  });

  test("chrome won't let it make a sound: the popup says so, and nothing piles up for later", async () => {
    w = world();
    w.host.front = 1;
    w.opts.blocked = true;
    const page = w.start("content", "page-entry", 1);
    const popup = w.start("popup", "popup");
    await write(page, SECRET.repeat(4));
    await wait(2500);
    expect(popup.document.getElementById("state")!.textContent).toMatch(/sound/);
    expect(popup.document.getElementById("state")!.textContent).not.toMatch(/talking|waiting/);
    w.opts.blocked = false;
    w.reset();
    await write(page, "Right. ");
    await wait(400);
    expect(w.notes().length).toBeLessThan(12);
  });

  test("a browser with no hidden page says so", async () => {
    w = world();
    w.host.offscreen = false;
    w.sleep();
    const popup = w.start("popup", "popup");
    await wait(100);
    expect(popup.document.getElementById("state")!.textContent).toMatch(/browser/);
  });

  test("the popup left open past the player's bedtime can still play the last one", async () => {
    w = world();
    w.host.front = 1;
    await write(w.start("content", "page-entry", 1), SECRET);
    await wait(500);
    const popup = w.start("popup", "popup");
    await wait(200);
    w.closePlayer();
    await wait(100);
    w.reset();
    (popup.document.getElementById("again") as any).click();
    await wait(3000);
    expect(w.notes().length).toBeGreaterThan(5);
  });
});
