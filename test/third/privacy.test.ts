import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "bun:test";
import { CHOICES } from "../../src/directions";
import { WHERE } from "../../src/extension/wire";
import { SITES } from "../../src/sites";
import { build, SECRET, wait, world, write } from "../world";

/**
 * site/privacy.html, against what crosses between the parts and what's kept.
 * `test.failing` is something the page should say and doesn't yet.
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
const policy = (await Bun.file("site/privacy.html").text()).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

/** Everything in there, with the way to it. */
function* leaves(x: unknown, path = ""): Generator<[string, unknown]> {
  if (Array.isArray(x)) for (const y of x) yield* leaves(y, path);
  else if (typeof x === "object" && x !== null) for (const [k, v] of Object.entries(x)) yield* leaves(v, path ? `${path}.${k}` : k);
  else yield [path, x];
}
const STROKE = ["type", "stream", "at", "chars", "words", "lines", "place", "level", "ordinal", "opens", "begins", "stop", "past", "indent", "asking", "sentence", "block", "sofar", "total", "grain"];
const EVENT = [...STROKE, "from", "seed", "how", "asked"];

/** A morning: a reply with most things in it, a video next door, the popup, and it again. */
async function morning(): Promise<void> {
  const page = w.start("content", "page-entry", 1);
  await write(page, SECRET.repeat(2));
  const m = page.document.createElement("div");
  m.setAttribute("data-is-streaming", "true");
  page.document.body.append(m);
  for (const [part, leaf] of [["<h2></h2>", "h2"], ["<ul><li></li></ul>", "li"], ["<pre><code></code></pre>", "code"], ["<table><tr><td></td></tr></table>", "td"], ["<p></p>", "p"]] as const) {
    m.insertAdjacentHTML("beforeend", part);
    for (const word of "Marigold hid the 41 lamps at marigold@example.com, didn't she? ".split(/(?<= )/)) {
      m.querySelector(leaf)!.append(word);
      await wait(40);
    }
  }
  m.setAttribute("data-is-streaming", "false");
  w.host.tabs.set(9, { audible: true, muted: false });
  w.host.onUpdated.tell(9, { audible: true });
  await wait(5000);
  w.host.tabs.set(9, { audible: false, muted: false });
  w.host.onUpdated.tell(9, { audible: false });
  const p: any = w.start("popup", "popup");
  await wait(500);
  p.document.getElementById("again").click();
  await wait(3000);
}

describe("what it knows", () => {
  test("a chat page passes on what's on this list, and no more", async () => {
    await morning();
    const events = w.sent.filter((m: any) => m.t === "event" || m.t === "sofar" || m.t === "look");
    expect(events.length).toBeGreaterThan(50);
    const seen = new Set(events.flatMap((m) => [...leaves(m)].map(([k]) => k)));
    const known = ["t", "front", "keep", "now", ...EVENT.flatMap((k) => [`event.${k}`, `events.${k}`])];
    expect([...seen].filter((k) => !known.includes(k))).toEqual([]);
  });

  test("what's kept is on this list, and no more", async () => {
    await morning();
    const known = [
      "kept.from", ...EVENT.map((k) => `kept.events.${k}`),
      ...["lately", "today", "counted", "lastSound"].map((k) => `tally.${k}`),
      ...["on", "at", "lately", "wait", "early"].map((k) => `others.${k}`),
    ];
    const seen = new Set([...leaves(w.host.store.session)].map(([k]) => k));
    // The one with most things in it, so nothing's missing because it wasn't tried.
    expect(new Set(w.kept()!.events.map((e) => e.place))).toEqual(new Set([undefined, "heading", "list", "code", "table", "prose"]));
    expect([...seen].filter((k) => !known.includes(k))).toEqual([]);
  });

  test("every piece of text that crosses or is kept is one of ours, not one of theirs", async () => {
    await morning();
    const ours = new Set([
      ...SITES.map((s) => s.id), ...CHOICES.map((d) => d.id), WHERE, "",
      ..."background player wake hello remember settings outside again hush event sofar look nudge over kept begin stroke end gestures now note damp".split(" "),
      ..."thinking prose heading list quote table code tool none word clause line sentence question done stopped lost lead inner bass color blocked broken".split(" "),
    ]);
    const odd = [w.sent, w.host.store].flatMap((x) => [...leaves(x)])
      .filter(([k, v]) => typeof v === "string" && !ours.has(v) && !(/stream$/.test(k) && /^([a-z0-9]{1,6}|again)-\d+$/.test(v)));
    expect(odd).toEqual([]);
    expect(JSON.stringify([w.sent, w.host.store]).toLowerCase()).not.toMatch(/marigold|lighthouse|lamps|example/);
  });

  test("a private window: the rhythm and the minutes aren't kept", async () => {
    w.host.hidden.add(1);
    await write(w.start("content", "page-entry", 1), SECRET.repeat(4));
    await wait(12_000);
    expect(w.notes().length).toBeGreaterThan(5);
    expect(w.kept() ?? null).toBeNull();
    expect((w.host.store.session.tally as any)?.today ?? 0).toBe(0);
  });

  // `front`, with every piece.
  test.failing("the page says the rest of it is told whether you're looking at the tab", async () => {
    await morning();
    expect(w.sent.some((m: any) => m.t === "event" && "front" in m)).toBe(true);
    expect(policy).toMatch(/whether (the tab|it)('s| is| was) (the one )?(in front|you're looking at)|whether you're looking/);
  });
  // `tally.lastSound`, wall-clock seconds.
  test.failing("the page says it keeps when it last played", async () => {
    await morning();
    expect((w.host.store.session.tally as any).lastSound).toBeGreaterThan(0);
    expect(policy).toMatch(/when it last (played|made)/);
  });
});
