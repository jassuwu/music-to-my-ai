import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "bun:test";
import type { Window } from "happy-dom";
import { SITES } from "../src/sites";
import { build, SECRET, wait, world, write } from "./world";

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
const at = (win: Window, id: string): any => win.document.getElementById(id);
const seconds = (b: Blob): number => (b.size - 44) / 48000 / 6;

describe("the popup", () => {
  test("open the whole time: when the reply's over it can be played again, or saved", async () => {
    const popup = w.start("popup", "popup");
    await wait(200);
    expect(at(popup, "save").disabled).toBe(true);
    await write(w.start("content", "page-entry", 1), SECRET);
    await wait(400);
    expect(at(popup, "save").disabled).toBe(false);
    expect(at(popup, "again").disabled).toBe(false);
    at(popup, "again").click();
    await wait(300);
    expect(at(popup, "again").textContent).toBe("stop");
    expect(at(popup, "again").disabled).toBe(false);
  });

  test("opened half way through: what it saves is all of it, and not until there is an all of it", async () => {
    const page = w.start("content", "page-entry", 1);
    const writing = write(page, SECRET.repeat(4));
    await wait(800);
    const popup = w.start("popup", "popup");
    await wait(100);
    expect(at(popup, "save").disabled).toBe(true);
    await writing;
    await wait(400);
    const { events } = w.kept()!;
    at(popup, "save").focus();
    at(popup, "save").click();
    // Greying out a button someone's standing on drops them back at the top of the page.
    expect(at(popup, "save").disabled).toBe(false);
    for (let i = 0; i < 400 && w.files.length === 0; i++) await wait(5);
    expect(w.files.length).toBe(1);
    expect(seconds(w.files[0]!.blob)).toBeCloseTo(events.at(-1).at + 7, 1);
  }, 20000);

  test("the volume stays where the finger is", async () => {
    w.host.slow = 40;
    const popup = w.start("popup", "popup");
    await wait(100);
    const writing = write(w.start("content", "page-entry", 1), SECRET.repeat(2));
    await wait(600);
    const slider = at(popup, "volume");
    slider.focus();
    let jumps = 0;
    for (let to = 59; to >= 20; to--) {
      slider.value = String(to);
      slider.dispatchEvent(new popup.Event("input"));
      for (let i = 0; i < 3; i++) {
        await wait(5);
        if (slider.value !== String(to)) jumps++;
      }
    }
    expect(jumps).toBe(0);
    await wait(100);
    expect(w.host.store.local.volume).toBe(0.2);
    await writing;
  });

  test("told to leave a site alone, it doesn't offer to play that site's last one", async () => {
    await write(w.start("content", "page-entry", 1), SECRET);
    await wait(400);
    const popup = w.start("popup", "popup");
    await wait(200);
    expect(at(popup, "again").disabled).toBe(false);
    at(popup, "skip").click();
    await wait(200);
    expect(w.kept()).toBeNull();
    expect(at(popup, "again").disabled).toBe(true);
    expect(at(popup, "save").disabled).toBe(true);
  });

  test("told to leave a site alone while its last one plays again, it doesn't call it made up", async () => {
    await write(w.start("content", "page-entry", 1), SECRET);
    await wait(400);
    const popup = w.start("popup", "popup");
    await wait(200);
    at(popup, "again").click();
    await wait(200);
    expect(state(popup)).toBe("the last one, again.");
    at(popup, "skip").click();
    await wait(200);
    expect(w.kept()).toBeNull();
    expect(state(popup)).toBe("the last one, again.");
    at(popup, "again").click();
    await wait(200);
    expect(state(popup)).toBe("not playing claude. you said.");
    expect(at(popup, "again").disabled).toBe(true);
  });

  test("a reply too long to remember all of still has an end", async () => {
    await wait(100);
    const tab = w.host.make("content", 1);
    void tab.runtime.sendMessage({ to: "background", t: "wake" });
    await wait(200);
    const port = tab.runtime.connect({ name: "reply" });
    const say = (event: object): void => port.postMessage({ t: "event", front: true, keep: true, event: { stream: "x", at: 0, ...event } });
    const stroke = { type: "stroke", words: 1, chars: 4, lines: 0, place: "prose", level: 0, ordinal: 0, cells: 0, indent: 0, grain: 0.5, opens: false, begins: false, stop: "" };
    say({ type: "begin", from: "claude", seed: 3 });
    await wait(50);
    for (let i = 0; i < 4100; i++) say(stroke);
    say({ type: "end", how: "done", asked: false });
    await wait(300);
    expect(w.kept()!.events.length).toBeLessThan(4100);
    expect(w.kept()!.events.at(-1).type).toBe("end");
  }, 20000);

  test("opened when it's over: there's something to play again and to save at once, without waking anybody", async () => {
    await write(w.start("content", "page-entry", 1), SECRET);
    await wait(400);
    w.closePlayer();
    w.sleep();
    w.host.openBackground = null;
    w.sent.length = 0;
    const popup = w.start("popup", "popup");
    await wait(5);
    expect(at(popup, "again").disabled).toBe(false);
    expect(at(popup, "save").disabled).toBe(false);
    expect(w.sent.some((m: any) => m.t === "last")).toBe(false);
  });

  test("a page that's too busy to say where we are doesn't hold the rest up", async () => {
    await wait(50);
    w.host.make("content", 1).runtime.onMessage.addListener(() => true);
    const popup = w.start("popup", "popup");
    await wait(20);
    expect(popup.document.querySelectorAll(".sound").length).toBeGreaterThan(2);
    expect(at(popup, "on").checked).toBe(true);
    expect(at(popup, "key").textContent).toBe("on and off: ⌥⇧M");
    // It doesn't know yet, so it doesn't say it can't.
    expect(at(popup, "state").textContent).toBe("");
  });

  test("the button says what it does with what, in words", async () => {
    const popup = w.start("popup", "popup");
    await wait(50);
    expect(at(popup, "save").textContent).toBe("save it");
    expect(at(popup, "save").title).toContain("wav");
  });

  const state = (win: Window): string => at(win, "state").textContent;
  test("talking, and nothing to hear: it says why", async () => {
    const popup = w.start("popup", "popup");
    const page = w.start("content", "page-entry", 1);
    await wait(100);
    const first = write(page, SECRET);
    await wait(300);
    expect(state(popup)).toBe("claude is talking.");
    at(popup, "volume").value = "0";
    at(popup, "volume").dispatchEvent(new popup.Event("input"));
    expect(state(popup)).toBe("claude is talking. the volume's at nothing.");
    await first;
    await wait(3000);
    expect(state(popup)).toBe("waiting for claude to say something. the volume's at nothing.");
    await w.host.make("popup").storage.local.set({ volume: 0.6, away: true });
    await wait(100);
    const second = write(page, SECRET);
    await wait(500);
    expect(state(popup)).toBe("claude is talking. you're looking at it, so i'm not playing.");
    // And it's the truth.
    w.reset();
    await second;
    expect(w.notes()).toEqual([]);
  }, 20000);

  test("only when you're looking at something else, and you are: it says nothing about not playing", async () => {
    await wait(50);
    await w.host.make("popup").storage.local.set({ away: true });
    const page = w.start("content", "page-entry", 2);
    const writing = write(page, SECRET.repeat(6));
    await wait(600);
    const popup = w.start("popup", "popup");
    await wait(1500);
    expect(w.notes().length).toBeGreaterThan(2);
    expect(state(popup)).toBe("claude is talking.");
    await writing;
  }, 20000);

  test("a page it can't read could be any of the nine", async () => {
    expect(SITES.length).toBe(9);
    const popup = w.start("popup", "popup");
    await wait(100);
    expect(state(popup)).toBe("can't read this page. if it's one of the nine i know, reload it.");
  });

  test("somebody new picks a sound: a made-up one plays, it says so, and it can be stopped", async () => {
    const popup = w.start("popup", "popup");
    await wait(200);
    expect(at(popup, "again").disabled).toBe(true);
    const other: any = popup.document.querySelectorAll("#sounds input")[1];
    other.click();
    await wait(100);
    expect(state(popup)).toBe("a made-up one, so you can hear it.");
    await wait(1500);
    expect(w.notes().length).toBeGreaterThan(2);
    expect(at(popup, "again").disabled).toBe(false);
    expect(at(popup, "again").textContent).toBe("stop");
    expect(at(popup, "save").disabled).toBe(true);
    at(popup, "again").click();
    await wait(400);
    expect(at(popup, "again").disabled).toBe(true);
    expect(at(popup, "again").textContent).toBe("play the last one again");
  });

  test("a long name and a long description run on like a sentence, with a space between for whoever hears it", async () => {
    const popup = w.start("popup", "popup");
    await wait(100);
    for (const row of popup.document.querySelectorAll(".sound")) expect(row.querySelector("b")!.nextSibling!.textContent).toBe(" ");
  });
});
