import { Window } from "happy-dom";
import { beforeEach, describe, expect, test } from "bun:test";
import type { Arrival, End } from "../src/core/types";

/** Pages that behave the way tracker/tickets/0006 and 0017 saw the real ones behave. */
const win = new Window({ url: "https://claude.ai/chat/1" });
Object.assign(globalThis, {
  window: win, document: win.document, MutationObserver: win.MutationObserver, Element: win.Element, Node: win.Node,
});
const { Watcher } = await import("../src/sites/watch");
const { pageFor } = await import("../src/sites/pages");
const { SITES } = await import("../src/sites");

const site = (id: string) => SITES.find((s) => s.id === id)!;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const doc = document;

function watch(id: string) {
  const got: Arrival[] = [];
  const log: string[] = [];
  let soon = 0;
  let how: End["how"] | null = null;
  const w = new Watcher(pageFor(site(id)), {
    soon: () => soon++,
    begin: () => log.push("begin"),
    arrive: (a) => (got.push(a), log.push(a.place)),
    end: (_, h) => ((how = h), log.push(h)),
  });
  const stop = w.start();
  return { got, log, stop, w, text: () => got.map((a) => a.text).join(""), how: () => how, soon: () => soon };
}

function el(html: string, into: Element = doc.body): Element {
  const box = doc.createElement("div");
  box.innerHTML = html;
  const first = box.firstElementChild!;
  into.appendChild(first);
  return first;
}

beforeEach(() => {
  doc.body.innerHTML = "";
});

describe("claude.ai", () => {
  test("hears a reply from its first letter to its true end", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"></div>');
    await wait(40);
    expect(o.soon()).toBeGreaterThan(0);
    const p = el("<p>Yes. </p>", m);
    await wait(40);
    p.append("It works, ");
    await wait(40);
    p.append("mostly.");
    await wait(40);
    el("<pre><code>let a = 1;\n</code></pre>", m);
    await wait(40);
    m.setAttribute("data-is-streaming", "false");
    await wait(300);
    o.stop();
    expect(o.text()).toBe("Yes. It works, mostly.let a = 1;\n");
    expect(o.log).toEqual(["begin", "prose", "prose", "prose", "code", "done"]);
  });

  test("a conversation you open is not performed", async () => {
    el('<div data-is-streaming="false"><p>Something from yesterday, quite long.</p></div>');
    const o = watch("claude");
    el('<div data-is-streaming="false"><p>Another old one that loads a moment later.</p></div>');
    await wait(80);
    o.stop();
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
    o.stop();
    expect(o.text()).toBe("One two.");
  });

  test("a list knows its place, and a nested one its depth", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"></div>');
    const ol = el("<ol><li>first</li></ol>", m);
    await wait(40);
    el("<li><p>second</p><ul><li>under it</li></ul></li>", ol);
    await wait(40);
    o.stop();
    expect(o.got.map((a) => [a.place, a.ordinal, a.level])).toEqual([["list", 1, 1], ["list", 2, 1], ["list", 1, 2]]);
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
    o.stop();
  });
});

describe("chatgpt.com", () => {
  test("ends on the row of buttons, not on the first pause", async () => {
    const o = watch("chatgpt");
    const turn = el('<article data-testid="conversation-turn-2"><div data-message-author-role="assistant"><p>So</p></div></article>');
    const p = turn.querySelector("p")!;
    await wait(40);
    p.append(" here");
    await wait(700);
    expect(o.how()).toBeNull();
    p.append(" it is.");
    await wait(40);
    el('<button data-testid="copy-turn-action-button">Copy</button>', turn);
    await wait(700);
    expect(o.how()).toBe("done");
    expect(o.text()).toBe("So here it is.");
    o.stop();
  });

  test("a node thrown away and put back longer is the same paragraph", async () => {
    const o = watch("chatgpt");
    const m = el('<div data-message-author-role="assistant"><p>The cat</p></div>');
    await wait(40);
    m.innerHTML = "<p>The cat <em>sat</em></p>";
    await wait(40);
    m.innerHTML = "<p>The cat <em>sat</em> down.</p>";
    await wait(40);
    o.stop();
    expect(o.text()).toBe("The cat sat down.");
    expect(new Set(o.got.map((a) => a.block)).size).toBe(1);
  });
});

describe("somewhere it hasn't been", () => {
  test("believes a stream after three goes, and owes nothing", async () => {
    const o = watch("gemini");
    const m = el('<model-response><p></p></model-response>');
    const p = m.querySelector("p")!;
    for (const w of ["It ", "depends ", "on ", "the ", "cat."]) {
      p.append(w);
      await wait(60);
    }
    o.stop();
    expect(o.text()).toBe("It depends on the cat.");
    expect(o.log[0]).toBe("begin");
  });

  test("a page that just loads its history says nothing", async () => {
    const o = watch("gemini");
    el("<model-response><p>All of an old answer, at once.</p></model-response>");
    await wait(80);
    el("<model-response><p>And another old answer, at once.</p></model-response>");
    await wait(80);
    o.stop();
    expect(o.log).toEqual([]);
  });
});
