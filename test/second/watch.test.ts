import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { el, fresh, over, say, wait, watch } from "./dom";

beforeEach(fresh);
afterEach(over);
const TURN = (n: number, inside: string, extra = ""): string => `<article data-testid="conversation-turn-${n}"><div data-message-author-role="assistant">${inside}</div>${extra}</article>`;
const COPY = '<button data-testid="copy-turn-action-button">Copy</button>';
const STOP = '<button data-testid="stop-button" aria-label="Stop streaming">x</button>';
const LONG = "Here is an answer, with quite enough words in it to be believed by now, and then some.";
const MINE = "how do i tell my boss that i am leaving next month";

describe("1. your own message box", () => {
  for (const id of ["grok", "mistral"]) test(`${id}: typing is silent, and the answer above it isn't`, async () => {
    const main = el("<main></main>");
    const box = el('<form><div contenteditable="true" class="tiptap ProseMirror"><p></p></div></form>').querySelector("p")!;
    const o = watch(id);
    await say(box, MINE);
    await wait(8000);
    expect(o.log).toEqual([]);
    el(STOP);
    el(`<div class="message-bubble"><div class="markdown"><p>${MINE}</p></div></div>`, main); // sent: it lands whole
    await wait(3000);
    expect(o.log).toEqual([]);
    await say(el('<div class="response-content-markdown"><p></p></div>', main).querySelector("p")!, LONG);
    expect(o.text()).toBe(LONG);
  });
  for (const how of ['contenteditable=""', 'contenteditable="plaintext-only"']) test(`a box that says ${how} is a box too`, async () => {
    const box = el(`<form><div ${how} class="prose"><p></p></div></form>`).querySelector("p")!;
    const o = watch("mistral");
    await say(box, MINE);
    expect(o.log).toEqual([]);
  });
});

describe("9. old text, put back on the page", () => {
  for (const id of ["claude", "grok"]) test(`${id}: drawn again after it's done, it's still old`, async () => {
    const main = el("<main></main>");
    const o = watch(id);
    const html = (on: boolean, text: string): string => (id === "claude" ? `<div data-is-streaming="${on}"><p>${text}</p></div>` : `<div class="response"><p>${text}</p></div>`);
    const stop = el(STOP);
    const m = el(html(true, ""), main);
    await say(m.querySelector("p")!, LONG);
    m.setAttribute("data-is-streaming", "false");
    stop.remove();
    await wait(5000);
    const n = o.got.length;
    main.innerHTML = html(false, LONG);
    await wait(8000);
    expect(o.got).toHaveLength(n);
  });
  test("away to an old chat and back to one still being written: only what's new", async () => {
    const main = el("<main></main>");
    const o = watch("claude");
    await say(el('<div data-is-streaming="true"><p></p></div>', main).querySelector("p")!, "The new answer goes on for a while and ");
    const n = o.got.length;
    main.innerHTML = '<div data-is-streaming="false"><p>An old answer in an old chat.</p></div>';
    await wait(2000);
    main.innerHTML = '<div data-is-streaming="true"><p>The new answer goes on for a while and then some.</p></div>';
    await wait(300);
    expect(o.got.slice(n).map((a) => a.text).join("")).toBe("then some.");
  });
  // chatgpt's stop button outstays the reply by seconds (ticket 0006), and a turn drawn afresh has no copy button for a moment.
  test("chatgpt: the turn drawn again just after it's done", async () => {
    const main = el("<main></main>");
    const o = watch("chatgpt");
    el(STOP);
    const turn = el(TURN(2, "<p></p>"), main);
    await say(turn.querySelector("p")!, LONG);
    el(COPY, turn);
    await wait(600);
    const n = o.got.length;
    main.innerHTML = TURN(2, `<p>${LONG}</p>`);
    await wait(60);
    el(COPY, main.firstElementChild!);
    await wait(1500);
    expect(o.got.slice(n).map((a) => a.text).join("")).toBe("");
  });
  test("chatgpt: the last answer drawn again as you press send", async () => {
    const main = el("<main></main>");
    main.innerHTML = TURN(2, `<p>${LONG}</p>`, COPY);
    const o = watch("chatgpt");
    await wait(100);
    el(STOP);
    main.innerHTML = TURN(2, `<p>${LONG}</p>`);
    await wait(50);
    el(COPY, main.firstElementChild!);
    await wait(1000);
    expect(o.text()).toBe("");
  });
});

/** `busy()` believes any button on the page with "stop" somewhere in its label. */
describe("a chat in the sidebar called 'how to stop snoring'", () => {
  const side = (): Element => el('<nav><button aria-label="More options for How to stop snoring">...</button></nav>');
  test("a guessed site still says when it's done", async () => {
    side();
    const main = el("<main></main>");
    const o = watch("gemini");
    const stop = el('<button aria-label="Stop response">x</button>');
    await say(el("<model-response><p></p></model-response>", main).querySelector("p")!, LONG);
    stop.remove();
    await wait(30_000);
    expect(o.log).toEqual(["begin", "done"]); // it hangs for ten minutes, then "lost"
  });
  test("what stops it, and what only says stop", async () => {
    const { isStop } = await import("../../src/sites/place");
    const says = (label: string): boolean => isStop(el(`<button aria-label="${label}">x</button>`));
    expect(["Stop response", "Stop streaming", "Stop", "stop generating"].map(says)).toEqual([true, true, true, true]);
    expect(["Stop reading aloud", "Stop dictation", "Stop sharing", "Don't stop", "Nonstop"].map(says)).toEqual([false, false, false, false, false]);
    expect(isStop(side().firstElementChild!)).toBe(false);
  });
  test("opening an old chat on chatgpt is still silent", async () => {
    side();
    const main = el("<main></main>");
    const o = watch("chatgpt");
    await wait(500);
    main.innerHTML = TURN(4, "<p>An old answer from last week.</p>");
    await wait(300);
    el(COPY, main.firstElementChild!);
    await wait(2000);
    expect(o.text()).toBe("");
  });
});

describe("the rest of what pages do", () => {
  for (const id of ["claude", "chatgpt"]) test(`${id}: built again from nothing on every token, it's one reply, once`, async () => {
    const main = el("<main></main>");
    const o = watch(id);
    el(STOP);
    const said = ["", "", ""];
    const paint = (on: boolean): void => {
      const inner = said.filter(Boolean).map((x) => `<p>${x}</p>`).join("");
      main.innerHTML = id === "claude" ? `<div data-is-streaming="${on}">${inner}</div>` : TURN(2, inner, on ? "" : COPY);
    };
    for (let i = 0; i < 3; i++) for (const x of ["First ", "a ", "paragraph. "]) { said[i] += x; paint(true); await wait(40); }
    paint(false);
    await wait(2000);
    expect(o.log).toEqual(["begin", "done"]);
    expect(o.text()).toBe("First a paragraph. ".repeat(3));
    expect(new Set(o.got.map((a) => a.block)).size).toBe(3);
  });
  test("so it is on a site it guesses at", async () => {
    const main = el("<main></main>");
    const o = watch("grok");
    el(STOP);
    let text = "";
    for (const x of `${LONG} ${LONG}`.split(/(?<= )/)) { text += x; main.innerHTML = `<div class="response"><p>${text}</p></div>`; await wait(60); }
    expect(o.log).toContain("begin"); // silence: every token is a new reply, and proof starts again
  });
  test("a model that says a thousand characters in a fifth of a second is heard whole", async () => {
    const main = el("<main></main>");
    const o = watch("chatjimmy");
    const stop = el(STOP);
    const p = el('<div class="response"><p></p></div>', main).querySelector("p")!;
    const text = LONG.repeat(12);
    for (let i = 0; i < text.length; i += 24) { p.append(text.slice(i, i + 24)); await wait(5); }
    stop.remove();
    await wait(8000);
    expect(o.log).toEqual(["begin", "done"]);
    expect(o.text()).toBe(text);
  });
  test("two answers side by side are one of them", async () => {
    const main = el("<main></main>");
    const o = watch("claude");
    const [a, b] = [0, 1].map(() => el('<div data-is-streaming="true"><p></p></div>', main).querySelector("p")!);
    for (let i = 0; i < 40; i++) { a!.append(`left ${i} `); b!.append(`right ${i} `); await wait(60); }
    for (const x of [a!, b!]) x.parentElement!.setAttribute("data-is-streaming", "false");
    await wait(3000);
    expect(o.log).toEqual(["begin", "done"]);
    expect(o.text().includes("left") && o.text().includes("right")).toBe(false);
  });
  test("answered again in the same text node: from the first word", async () => {
    const o = watch("claude");
    const m = el('<div data-is-streaming="true"><p></p></div>');
    const node = document.createTextNode("");
    m.firstElementChild!.append(node);
    const type = async (text: string): Promise<void> => { for (const x of text.split(/(?<= )/)) { node.data += x; await wait(40); } m.setAttribute("data-is-streaming", "false"); await wait(600); };
    await type(LONG);
    const n = o.got.length;
    node.data = "";
    m.setAttribute("data-is-streaming", "true");
    await wait(300);
    await type("This time it's shorter.");
    expect(o.got.slice(n).map((a) => a.text).join("")).toBe("This time it's shorter.");
  });
});
