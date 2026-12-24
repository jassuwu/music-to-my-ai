import { Window } from "happy-dom";
import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { Arrival, End } from "../src/core/types";

/**
 * Pages that behave the way tracker/tickets/0006, 0017 and
 * research/streaming-dom-anatomy.md saw the real ones behave, and then worse.
 * The clock is ours: a ninety second tool call takes no time at all, and a busy
 * Mac can't fail a test.
 */
const win = new Window({ url: "https://claude.ai/chat/1" });
Object.assign(globalThis, {
  window: win, document: win.document, MutationObserver: win.MutationObserver, Element: win.Element, Node: win.Node,
});
const { Watcher } = await import("../src/sites/watch");
const { pageFor } = await import("../src/sites/pages");
const { SITES } = await import("../src/sites");

const site = (id: string) => SITES.find((s) => s.id === id)!;
const doc = document;
/** Let `ms` go by, the way a page would feel it: timers, then observers. */
async function wait(ms: number): Promise<void> {
  const step = ms > 3000 ? 50 : 5;
  for (let t = 0; t < ms; t += step) {
    jest.advanceTimersByTime(step);
    for (let i = 0; i < 4; i++) await Promise.resolve();
  }
}

function watch(id: string, now?: () => number) {
  const got: Arrival[] = [];
  const log: string[] = [];
  let soon = 0;
  const hows: End["how"][] = [];
  const w = new Watcher(pageFor(site(id)), {
    soon: () => soon++,
    begin: () => log.push("begin"),
    arrive: (a) => (got.push(a), log.push(a.place)),
    end: (_, h) => (hows.push(h), log.push(h)),
  }, now);
  const stop = w.start();
  stops.push(stop);
  return { got, log, stop, w, hows, text: () => got.map((a) => a.text).join(""), how: () => hows.at(-1) ?? null, begins: () => log.filter((x) => x === "begin").length, soon: () => soon };
}
const stops: (() => void)[] = [];

function el(html: string, into: Element = doc.body): Element {
  const box = doc.createElement("div");
  box.innerHTML = html;
  const first = box.firstElementChild!;
  into.appendChild(first);
  return first;
}
/** Writes into something a word at a time. */
async function say(into: Element, text: string, gap = 40): Promise<void> {
  for (const word of text.split(/(?<= )/)) {
    into.append(word);
    await wait(gap);
  }
}

beforeEach(() => {
  jest.useFakeTimers();
  doc.body.innerHTML = "";
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  jest.useRealTimers();
});

describe("claude.ai", () => {
  test("hears a reply from its first letter to its true end", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"></div>');
    await wait(40);
    expect(o.soon()).toBeGreaterThan(0);
    const p = el("<p>Yes. </p>", m);
    await wait(40);
    await say(p, "It works, mostly.");
    el("<pre><code>let a = 1;\n</code></pre>", m);
    await wait(40);
    m.setAttribute("data-is-streaming", "false");
    await wait(300);
    expect(o.text()).toBe("Yes. It works, mostly.let a = 1;\n");
    expect(o.log).toEqual(["begin", "prose", "prose", "prose", "prose", "code", "done"]);
  });

  test("a conversation you open is not performed", async () => {
    el('<div data-is-streaming="false"><p>Something from yesterday, quite long.</p></div>');
    const o = watch("claude");
    el('<div data-is-streaming="false"><p>Another old one that loads a moment later.</p></div>');
    await wait(80);
    expect(o.log).toEqual([]);
  });

  test("buttons and tooltips are not the reply", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"><p>One </p><button>Copy</button></div>');
    await wait(40);
    el('<div role="tooltip">Copy to clipboard, please</div>', m);
    m.querySelector("button")!.textContent = "Copied to clipboard";
    await wait(40);
    m.querySelector("p")!.append("two.");
    await wait(40);
    expect(o.text()).toBe("One two.");
  });

  test("a list knows its place, and a nested one its depth", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"></div>');
    const ol = el("<ol><li>first</li></ol>", m);
    await wait(40);
    el("<li><p>second</p><ul><li>under it</li></ul></li>", ol);
    await wait(40);
    expect(o.got.map((a) => [a.place, a.ordinal, a.level])).toEqual([["list", 1, 1], ["list", 2, 1], ["list", 1, 2]]);
  });

  test("a table is rows all the way down, whatever is in the cells", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"></div>');
    const t = el("<table><thead><tr><th>name</th></tr></thead><tbody></tbody></table>", m);
    await wait(40);
    el("<table><tbody><tr><td><p>ada</p></td></tr></tbody></table>").querySelectorAll("tr").forEach((r) => t.querySelector("tbody")!.append(r));
    await wait(40);
    expect(o.got.map((a) => [a.place, a.ordinal])).toEqual([["table", 1], ["table", 2]]);
  });

  test("closing the tab is not an ending", async () => {
    const o = watch("claude");
    el('<div data-is-streaming="true"><p>Half a </p></div>');
    await wait(40);
    o.stop();
    expect(o.how()).toBe("lost");
  });

  test("pressing stop is", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"><p>Half a </p></div>');
    const b = el('<button aria-label="Stop response">x</button>') as unknown as HTMLButtonElement;
    await wait(40);
    b.click();
    m.setAttribute("data-is-streaming", "false");
    await wait(500);
    expect(o.how()).toBe("stopped");
  });

  test("a button that stops something else doesn't", async () => {
    const o = watch("claude");
    const p = el('<div data-is-streaming="true"><p>Half a </p></div>').querySelector("p")!;
    const b = el('<button aria-label="Stop sharing">x</button>') as unknown as HTMLButtonElement;
    await wait(40);
    b.click();
    await wait(400);
    await say(p, "sentence, and the other half of it.", 400);
    expect(o.hows).toEqual([]);
    expect(o.begins()).toBe(1);
  });

  test("answering again in the same place starts from the first letter", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"><p></p></div>');
    await say(m.querySelector("p")!, "The first answer, which was not very good and went on for a bit.");
    m.setAttribute("data-is-streaming", "false");
    await wait(500);
    m.innerHTML = "<p></p>";
    m.setAttribute("data-is-streaming", "true");
    await wait(300);
    const before = o.got.length;
    await say(m.querySelector("p")!, "The second one.");
    m.setAttribute("data-is-streaming", "false");
    await wait(500);
    expect(o.got.slice(before).map((a) => a.text).join("")).toBe("The second one.");
    expect(o.hows).toEqual(["done", "done"]);
  });

  test("changing conversation mid-reply is lost, and the old one you land on stays quiet", async () => {
    const o = watch("claude");
    const main = el("<main></main>");
    const p = el('<div data-is-streaming="true"><p></p></div>', main).querySelector("p")!;
    await say(p, "I was just about to tell you ");
    const heard = o.got.length;
    main.innerHTML = '<div data-is-streaming="false"><p>Short old answer.</p></div>';
    await wait(3000);
    expect(o.hows).toEqual(["lost"]);
    expect(o.got).toHaveLength(heard);
  });

  test("thinking that folds itself away isn't an answer, and the answer after it is heard", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"><div data-testid="thinking-block"><p></p></div></div>');
    await say(m.querySelector("p")!, "Let me see what they could mean by that. ".repeat(4), 10);
    expect(o.got.every((a) => a.place === "thinking")).toBe(true);
    m.firstElementChild!.innerHTML = "<span>Thought for 9s</span>";
    await wait(400);
    const before = o.got.length;
    await say(el("<p></p>", m), "They mean the cat.");
    expect(o.got.slice(before).map((a) => a.text).join("")).toBe("They mean the cat.");
    expect(o.got.at(-1)!.place).toBe("prose");
  });

  test("opening the thinking panel while it answers doesn't play the thoughts", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"><div data-testid="thinking-block"></div><p></p></div>');
    const p = m.querySelector("p")!;
    await say(p, "So the answer ");
    el(`<p>${"all the things it thought ".repeat(60)}</p>`, m.firstElementChild!);
    await wait(40);
    await say(p, "is no.");
    expect(o.text()).toBe("So the answer is no.");
  });

  test("a step that changes its label behind the answer isn't the answer", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"><div data-testid="tool-step">Searching</div><p></p></div>');
    const p = m.querySelector("p")!;
    await say(p, "I found ");
    m.firstElementChild!.textContent = "Searched nine places";
    await wait(40);
    await say(p, "it.");
    expect(o.got.filter((a) => a.place === "prose").map((a) => a.text).join("")).toBe("I found it.");
    expect(o.got.at(-1)!.block).toBe(o.got.at(-2)!.block);
  });

  test("an artifact next door is not the reply", async () => {
    el('<div class="font-claude-response"><p>An answer from before.</p></div>');
    const o = watch("claude");
    const panel = el('<div id="markdown-artifact" class="font-claude-response"><p></p></div>');
    await say(panel.querySelector("p")!, "Chapter one, in which a document is written in a panel.");
    await wait(8000);
    expect(o.log).toEqual([]);
  });

  test("a page that says it's writing for ten minutes and isn't was lost, not finished", async () => {
    const o = watch("claude");
    await say(el('<div data-is-streaming="true"><p></p></div>').querySelector("p")!, "And then the wifi ");
    await wait(120_000);
    expect(o.hows).toEqual([]);
    await wait(500_000);
    expect(o.hows).toEqual(["lost"]);
  });

  test("a hidden tab that gets the rest in one lump tells it in order, once", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"><p></p></div>');
    await say(m.querySelector("p")!, "So: ");
    await wait(45_000);
    m.querySelector("p")!.append("here it is.");
    m.insertAdjacentHTML("beforeend", `<ul><li>${"one ".repeat(300)}</li><li>two</li></ul><pre><code>done()\n</code></pre>`);
    m.setAttribute("data-is-streaming", "false");
    await wait(400);
    expect(o.log).toEqual(["begin", "prose", "prose", "list", "list", "code", "done"]);
    expect(o.text()).toBe(`So: here it is.${"one ".repeat(300)}twodone()\n`);
  });

  test("words with no spaces between them arrive too", async () => {
    const o = watch("claude");
    const p = el('<div data-is-streaming="true"><p></p></div>').querySelector("p")!;
    for (const c of ["猫は", "窓の", "そばで", "寝ています。"]) {
      p.append(c);
      await wait(40);
    }
    expect(o.text()).toBe("猫は窓のそばで寝ています。");
    expect(o.got).toHaveLength(4);
  });

  test("if they take the flag away it goes back to proving it, and still ends", async () => {
    const o = watch("claude");
    const m = el('<div class="font-claude-response"><p></p></div>');
    await say(m.querySelector("p")!, "No flag on this one, but it does move.");
    expect(o.begins()).toBe(1);
    expect(o.text()).toBe("No flag on this one, but it does move.");
    await wait(9000);
    expect(o.hows).toEqual(["done"]);
  });
});

const TURN = (n: number, inside = "", extra = ""): string =>
  `<article data-testid="conversation-turn-${n}"><h6 class="sr-only">ChatGPT said:</h6><div data-message-author-role="assistant">${inside}</div>${extra}</article>`;
const COPY = '<button data-testid="copy-turn-action-button">Copy</button>';
const STOP = '<button data-testid="stop-button" aria-label="Stop streaming">x</button>';

describe("chatgpt.com", () => {
  test("ends on the row of buttons, not on the first pause", async () => {
    const o = watch("chatgpt");
    el(STOP);
    const turn = el(TURN(2, "<p>So</p>"));
    const p = turn.querySelector("p")!;
    await wait(40);
    p.append(" here");
    await wait(700);
    expect(o.how()).toBeNull();
    p.append(" it is.");
    await wait(40);
    // The stop button is still there for seconds after. It's lying.
    el(COPY, turn);
    await wait(700);
    expect(o.how()).toBe("done");
    expect(o.text()).toBe("So here it is.");
  });

  test("the stop button turning up is the warning: something is coming", async () => {
    el(TURN(2, "<p>An old answer.</p>", COPY));
    const o = watch("chatgpt");
    el("<div>your question</div>");
    await wait(100);
    expect(o.soon()).toBe(0);
    const b = el(STOP);
    await wait(100);
    expect(o.soon()).toBe(1);
    // Once is enough, however long it takes to think.
    for (let i = 0; i < 10; i++) {
      el("<div>something else moves</div>");
      await wait(300);
    }
    expect(o.soon()).toBe(1);
    b.remove();
    await wait(100);
    el(STOP);
    await wait(100);
    expect(o.soon()).toBe(2);
    expect(o.log).toEqual([]);
  });

  test("a node thrown away and put back longer is the same paragraph", async () => {
    const o = watch("chatgpt");
    el(STOP);
    const m = el('<div data-message-author-role="assistant"><p>The cat</p></div>');
    await wait(40);
    m.innerHTML = "<p>The cat <em>sat</em></p>";
    await wait(40);
    m.innerHTML = "<p>The cat <em>sat</em> down.</p>";
    await wait(40);
    expect(o.text()).toBe("The cat sat down.");
    expect(new Set(o.got.map((a) => a.block)).size).toBe(1);
    // ...and a new paragraph in the same breath is a new one.
    m.innerHTML = "<p>The cat <em>sat</em> down.</p><p>Then up.</p>";
    await wait(40);
    expect(new Set(o.got.map((a) => a.block)).size).toBe(2);
  });

  test("a minute and a half in a tool isn't an ending", async () => {
    const o = watch("chatgpt");
    el(STOP);
    const turn = el(TURN(2, "<p></p>"));
    const p = turn.querySelector("p")!;
    await say(p, "Let me look that up.");
    await wait(90_000);
    expect(o.hows).toEqual([]);
    await say(p, " It was Tuesday.");
    el(COPY, turn);
    await wait(500);
    expect(o.log.filter((x) => x === "begin" || x === "done")).toEqual(["begin", "done"]);
  });

  test("the stop button blinking isn't one either", async () => {
    const o = watch("chatgpt");
    const turn = el(TURN(2, "<p></p>"));
    const p = turn.querySelector("p")!;
    for (let i = 0; i < 6; i++) {
      const b = el(STOP);
      await say(p, "word after word ");
      b.remove();
      await wait(900);
    }
    expect(o.hows).toEqual([]);
    expect(o.begins()).toBe(1);
  });

  test("the pretend message they put up first and swap for the real one is one reply", async () => {
    const o = watch("chatgpt");
    el(STOP);
    const turn = el(TURN(2, "<p></p>"));
    await say(turn.querySelector("p")!, "Right, the ");
    turn.querySelector("[data-message-author-role]")!.replaceWith(el('<div data-message-author-role="assistant" data-message-id="real"><p>Right, the thing</p></div>'));
    await wait(40);
    await say(turn.querySelector("p")!, " is this.");
    expect(o.log.filter((x) => x !== "prose")).toEqual(["begin"]);
    expect(o.text()).toBe("Right, the thing is this.");
  });

  test("so is the whole turn being swapped", async () => {
    const o = watch("chatgpt");
    el(STOP);
    const main = el("<main></main>");
    const turn = el(TURN(2, "<p></p>"), main);
    await say(turn.querySelector("p")!, "Right, the ");
    main.innerHTML = TURN(3, "<p>Right, the thing</p>");
    await wait(40);
    await say(main.querySelector("p")!, " is this.");
    expect(o.log.filter((x) => x !== "prose")).toEqual(["begin"]);
    expect(o.text()).toBe("Right, the thing is this.");
  });

  test("carrying on in a second message after a tool is the same turn", async () => {
    const o = watch("chatgpt");
    el(STOP);
    const turn = el(TURN(2, "<p></p>"));
    await say(turn.querySelector("p")!, "Looking it up.");
    await wait(5000);
    const second = el('<div data-message-author-role="assistant"><p></p></div>', turn);
    await say(second.querySelector("p")!, "Found it.");
    el(COPY, turn);
    await wait(500);
    expect(o.log.filter((x) => x !== "prose")).toEqual(["begin", "done"]);
    expect(o.text()).toBe("Looking it up.Found it.");
  });

  test("opening an old conversation whose buttons turn up late says nothing", async () => {
    const o = watch("chatgpt");
    const main = el("<main></main>");
    main.innerHTML = TURN(2, "<p>Yes.</p>") + TURN(4, "<p>A short old answer.</p>");
    await wait(300);
    for (const t of main.querySelectorAll("article")) el(COPY, t);
    await wait(8000);
    expect(o.log).toEqual([]);
  });

  test("editing an earlier message, so an old answer is last again, says nothing", async () => {
    const main = el("<main></main>");
    main.innerHTML = TURN(2, "<p>Yes.</p>") + TURN(4, "<p>The latest.</p>", COPY);
    const o = watch("chatgpt");
    await wait(100);
    el(STOP);
    main.lastElementChild!.remove();
    await wait(400);
    expect(o.log).toEqual([]);
    const next = el(TURN(4, "<p></p>"), main);
    await say(next.querySelector("p")!, "A new answer.");
    expect(o.text()).toBe("A new answer.");
  });

  test("two answers side by side: one of them, and one ending", async () => {
    const o = watch("chatgpt");
    el(STOP);
    const turn = el(TURN(2, "<p></p>"));
    const left = turn.querySelector("p")!;
    await say(left, "The left ");
    const right = el('<div data-message-author-role="assistant"><p></p></div>', turn).querySelector("p")!;
    for (const [l, r] of [["one ", "The right "], ["says ", "one "], ["yes ", "says "], ["to it.", "no."]] as const) {
      left.append(l);
      right.append(r);
      await wait(120);
    }
    el(COPY, turn);
    await wait(500);
    expect(o.log.filter((x) => x !== "prose")).toEqual(["begin", "done"]);
    // At most one change of place: it moved over once and stayed.
    const blocks = o.got.map((a) => a.block);
    expect(blocks.filter((b, i) => i > 0 && b !== blocks[i - 1]).length).toBeLessThanOrEqual(1);
  });

  test("turns changing their numbers change nothing", async () => {
    const o = watch("chatgpt");
    el(STOP);
    const turn = el(TURN(2, "<p></p>"));
    const p = turn.querySelector("p")!;
    for (const n of [3, 2, 3, 2]) {
      turn.setAttribute("data-testid", `conversation-turn-${n}`);
      await say(p, "still going ");
    }
    expect(o.log.filter((x) => x !== "prose")).toEqual(["begin"]);
  });

  test("a busy sidebar isn't looked at twice while a reply is being written", async () => {
    let asked = 0;
    const real = doc.querySelectorAll.bind(doc);
    const nav = el("<nav></nav>");
    const side = el("<div></div>");
    const o = watch("chatgpt");
    el(STOP);
    const p = el(TURN(2, "<p></p>")).querySelector("p")!;
    await say(p, "Off we go ");
    (doc as any).querySelectorAll = (s: string) => (asked++, real(s));
    for (let i = 0; i < 40; i++) {
      el(`<a>chat ${i}</a>`, i % 2 ? nav : side);
      p.append("word ");
      await wait(30);
    }
    delete (doc as any).querySelectorAll;
    expect(o.text()).toContain("word word");
    expect(asked).toBeLessThan(3);
  });

  test("a redesign with none of the names we know is silence", async () => {
    const o = watch("chatgpt");
    const p = el('<section class="a1"><div class="b2"><p></p></div></section>').querySelector("p")!;
    await say(p, "Everything is called something else now, and this still streams.");
    await wait(10_000);
    expect(o.log).toEqual([]);
  });
});

describe("somewhere it hasn't been", () => {
  test("believes a stream after three goes, and owes nothing", async () => {
    const o = watch("gemini");
    const m = el("<model-response><p></p></model-response>");
    await say(m.querySelector("p")!, "It depends on the cat.", 60);
    expect(o.text()).toBe("It depends on the cat.");
    expect(o.log[0]).toBe("begin");
  });

  test("a page that just loads its history says nothing", async () => {
    const o = watch("gemini");
    el("<model-response><p>All of an old answer, at once.</p></model-response>");
    await wait(80);
    el("<model-response><p>And another old answer, at once.</p></model-response>");
    await wait(80);
    expect(o.log).toEqual([]);
  });

  test("what it wasn't sure about is forgotten, not saved up", async () => {
    const o = watch("gemini");
    const p = el("<model-response><p></p></model-response>").querySelector("p")!;
    // A clock on the page: grows, slowly, for minutes. Never a stream.
    for (let i = 0; i < 30; i++) {
      p.append(`${i} minutes ago `);
      await wait(4000);
    }
    expect(o.log).toEqual([]);
    await say(p, "Now it talks. For real this time.", 60);
    expect(o.text()).toBe("Now it talks. For real this time.");
  });

  test("a loader that grows and shrinks for ever never plays, and leaves nothing behind", async () => {
    const o = watch("gemini");
    const p = el("<model-response><p></p></model-response>").querySelector("p")!;
    for (let i = 0; i < 30; i++) {
      p.textContent = `thinking${".".repeat(i % 4)}`;
      await wait(150);
    }
    expect(o.log).toEqual([]);
  });

  test("a stop button that was there and went is an ending; a pause isn't", async () => {
    const o = watch("gemini");
    const p = el("<model-response><p></p></model-response>").querySelector("p")!;
    const b = el('<button aria-label="Stop response">x</button>');
    await say(p, "One thing, and ", 60);
    await wait(20_000);
    expect(o.hows).toEqual([]);
    await say(p, "then another.", 60);
    b.remove();
    await wait(3000);
    expect(o.hows).toEqual(["done"]);
  });

  test("with nothing to go on it waits a good while before calling it over", async () => {
    const o = watch("gemini");
    const p = el("<model-response><p></p></model-response>").querySelector("p")!;
    await say(p, "One thing, and then, after some thought, ", 60);
    await wait(4000);
    expect(o.hows).toEqual([]);
    await say(p, "another.", 60);
    await wait(8000);
    expect(o.hows).toEqual(["done"]);
    expect(o.begins()).toBe(1);
  });
});

describe("whatever happens", () => {
  test("a reply emptied and filled again a moment later isn't said twice", async () => {
    const o = watch("chatgpt");
    el(STOP);
    const m = el(TURN(2, "<p></p>")).querySelector("[data-message-author-role]")!;
    await say(m.querySelector("p")!, "A fairly long sentence that they are about to draw again ");
    m.innerHTML = "";
    await wait(120);
    m.innerHTML = "<p>A fairly long sentence that they are about to draw again </p>";
    await wait(120);
    await say(m.querySelector("p")!, "and carry on.");
    expect(o.text()).toBe("A fairly long sentence that they are about to draw again and carry on.");
    expect(o.begins()).toBe(1);
  });

  test("a page with some other stop button on it all day still hears the next reply", async () => {
    const o = watch("gemini");
    el('<button aria-label="Stop reading aloud">x</button>');
    await say(el("<model-response><p></p></model-response>").querySelector("p")!, "The first one, all of it.", 60);
    await wait(5000);
    await say(el("<model-response><p></p></model-response>").querySelector("p")!, "The second one, all of it.", 60);
    expect(o.text()).toBe("The first one, all of it.The second one, all of it.");
    expect(o.hows).toEqual(["done"]);
  });

  test("a hidden tab's timers are late; a nudge from outside keeps it moving", async () => {
    let clock = 0;
    const o = watch("claude", () => clock);
    const m = el('<div data-is-streaming="true"><p></p></div>');
    const p = m.querySelector("p")!;
    for (const word of ["one ", "two ", "three."]) {
      p.append(word);
      for (let i = 0; i < 4; i++) await Promise.resolve();
      clock += 0.25;
      o.w.nudge();
    }
    m.setAttribute("data-is-streaming", "false");
    for (let i = 0; i < 4; i++) await Promise.resolve();
    clock += 0.25;
    o.w.nudge();
    expect(o.text()).toBe("one two three.");
    expect(o.hows).toEqual(["done"]);
  });

  test("a long busy page doesn't get searched without a rest", async () => {
    let clock = 0;
    let searches = 0;
    const slow = { sure: false, busy: () => false, state: () => "unknown" as const, replies: () => (searches++, (clock += 0.006), []) };
    const w = new Watcher(slow, { begin() {}, arrive() {}, end() {} }, () => clock);
    stops.push(w.start());
    for (let i = 0; i < 100; i++) {
      el(`<a>${i}</a>`);
      for (let k = 0; k < 4; k++) await Promise.resolve();
      clock += 0.03;
    }
    // Three seconds, six milliseconds a go: a few percent, not a fifth.
    expect(searches).toBeLessThan(25);
  });

  test("a page that throws at us gets silence, and another chance", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"><p></p></div>');
    await say(m.querySelector("p")!, "Going well ");
    Object.defineProperty(m, "textContent", { configurable: true, get: () => { throw new Error("no"); } });
    m.querySelector("p")!.append("and then ");
    await wait(60);
    expect(o.hows).toEqual(["lost"]);
    m.remove();
    await say(el('<div data-is-streaming="true"><p></p></div>').querySelector("p")!, "Next one.");
    expect(o.text().endsWith("Next one.")).toBe(true);
  });

  test("stopped means stopped: nothing is looked at after that", async () => {
    const o = watch("claude");
    o.stop();
    await say(el('<div data-is-streaming="true"><p></p></div>').querySelector("p")!, "Can you hear me?");
    expect(o.log).toEqual([]);
  });
});

/** Found by someone deciding whether to run this on their own chats. */
describe("what a second reader found", () => {
  for (const box of ['<form><textarea></textarea></form>', '<form><div contenteditable="true" class="tiptap ProseMirror"><p></p></div></form>'])
    test(`the box you type in isn't the answer: ${box.slice(6, 60)}`, async () => {
      const main = el("<main></main>");
      el(box);
      const o = watch("grok");
      const p = el('<div class="message-bubble"><div class="response-content-markdown"><p></p></div></div>', main).querySelector("p")!;
      await say(p, "Here is an answer, with quite enough words in it to be believed by now.", 60);
      await wait(8000);
      expect(o.begins()).toBe(1);
      expect(o.how()).toBe("done");
      expect(o.text()).toBe("Here is an answer, with quite enough words in it to be believed by now.");
    });

  test("an old chat that fills itself in over a second stays silent", async () => {
    const o = watch("grok");
    const m = el('<div class="response-content-markdown"></div>', el("<main></main>"));
    for (const html of ["<p>Yesterday's answer, first bit.</p>", "<p>Then the second bit of it.</p>", "<pre><code>const x = 1;</code></pre>", "<p>And the last of it.</p>"]) {
      m.insertAdjacentHTML("beforeend", html);
      await wait(250);
    }
    await wait(8000);
    expect(o.log).toEqual([]);
  });

  test("but one written a paragraph at a time is heard, if there's a way to stop it", async () => {
    const o = watch("grok");
    el('<button aria-label="Stop generating">x</button>');
    const m = el('<div class="response-content-markdown"></div>', el("<main></main>"));
    for (const word of ["one", "two", "three", "four"]) {
      m.insertAdjacentHTML("beforeend", `<p>paragraph number ${word}, whole.</p>`);
      await wait(400);
    }
    expect(o.begins()).toBe(1);
  });

  const TURN = (n: number, inside: string, extra = ""): string => `<article data-testid="conversation-turn-${n}"><div data-message-author-role="assistant">${inside}</div>${extra}</article>`;
  test("scrolling up during a reply, where the page only keeps what's on screen, and back down", async () => {
    const o = watch("chatgpt");
    el('<button data-testid="stop-button" aria-label="Stop streaming">x</button>');
    const main = el("<main></main>");
    const turn = el(TURN(9, "<p></p>"), main);
    await say(turn.querySelector("p")!, "The new answer goes on for a while and ", 60);
    const before = o.got.length;
    turn.remove();
    el(TURN(3, "<p>An old answer from this morning, all of it.</p>", '<button data-testid="copy-turn-action-button">Copy</button>'), main);
    await wait(1000);
    main.innerHTML = "";
    const back = el(TURN(9, "<p>The new answer goes on for a while and never once stops for breath </p>"), main);
    await wait(300);
    await say(back.querySelector("p")!, "until it does.", 60);
    const after = o.got.slice(before).map((a) => a.text).join("");
    expect(after).not.toContain("The new answer");
    expect(after).toContain("until it does.");
  });

  test("a new answer that opens the way the last one did is still heard from the start", async () => {
    const o = watch("claude");
    for (const rest of ["the first time.", "another time altogether."]) {
      const m = el('<div data-is-streaming="true"><p></p></div>');
      await say(m.querySelector("p")!, `Good question, and there are two answers, ${rest}`);
      m.setAttribute("data-is-streaming", "false");
      await wait(500);
    }
    expect(o.hows).toEqual(["done", "done"]);
    expect(o.text().match(/Good question/g)?.length).toBe(2);
  });

  test("esc stops it: that's stopped, not done. Esc for something else isn't", async () => {
    const o = watch("claude");
    const esc = (): unknown => doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as never);
    const m = el('<div data-is-streaming="true"><p></p></div>');
    await say(m.querySelector("p")!, "Half of a ");
    esc();
    m.setAttribute("data-is-streaming", "false");
    await wait(500);
    expect(o.how()).toBe("stopped");
    const n = el('<div data-is-streaming="true"><p></p></div>');
    await say(n.querySelector("p")!, "A whole ");
    esc();
    await wait(1200);
    await say(n.querySelector("p")!, "answer, with a menu closed half way.");
    n.setAttribute("data-is-streaming", "false");
    await wait(500);
    expect(o.how()).toBe("done");
  });

  test("a very long reply is looked at less often, and nothing's missed", async () => {
    // A clock that says counting took as long as it does on a real page.
    let extra = 0;
    let looks = 0;
    const o = watch("claude", () => Date.now() / 1000 + extra);
    const w = o.w as unknown as { look(): void };
    const look = w.look.bind(o.w);
    w.look = () => (looks++, look());
    const m = el('<div data-is-streaming="true"><p>So. </p></div>');
    await wait(60);
    const p = m.querySelector("p")!;
    Object.defineProperty(m, "textContent", { get() { extra += 0.005; return p.textContent; } });
    looks = 0;
    await say(p, "word ".repeat(100), 30);
    expect(looks).toBeLessThan(40);
    m.setAttribute("data-is-streaming", "false");
    await wait(600);
    expect(o.text()).toBe(`So. ${"word ".repeat(100)}`);
    expect(o.how()).toBe("done");
  });
});
