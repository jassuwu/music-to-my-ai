import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { SITES } from "../../src/sites";
import { isStop } from "../../src/sites/place";
import { el, fresh, over, say, wait, watch } from "../second/dom";

beforeEach(fresh);
afterEach(over);

const COPY = '<button data-testid="copy-turn-action-button">Copy</button>';
/** One answer, built the way each page builds it: tracker/tickets/0006 and 0017, and class names for the seven nobody has watched. */
const SHAPES: Record<string, (inner: string, busy: boolean) => string> = {
  claude: (x, b) => `<div data-is-streaming="${b}"><div class="font-claude-response">${x}</div></div>`,
  chatgpt: (x, b) => `<article data-testid="conversation-turn-2"><h6 class="sr-only">ChatGPT said:</h6><div data-message-author-role="assistant"><div class="markdown prose">${x}</div></div>${b ? "" : COPY}</article>`,
  gemini: (x) => `<model-response><message-content><div class="markdown">${x}</div></message-content></model-response>`,
  deepseek: (x) => `<div class="_4f9bf79"><div class="ds-markdown">${x}</div></div>`,
  grok: (x) => `<div class="message-bubble"><div class="response-content-markdown">${x}</div></div>`,
  perplexity: (x) => `<div id="markdown-content-0"><div class="prose">${x}</div></div>`,
  mistral: (x) => `<div data-message-author-role="assistant"><div class="markdown-container-style">${x}</div></div>`,
  t3: (x) => `<div role="article" data-message-role="assistant"><div class="prose">${x}</div></div>`,
  chatjimmy: (x) => `<div class="message assistant">${x}</div>`,
};
const ALL = SITES.map((s) => s.id);
/** deepseek's stop button has no name. */
const stopOf = (id: string): string | null => (id === "deepseek" ? null : `<button ${id === "chatgpt" ? 'data-testid="stop-button" ' : ""}aria-label="Stop response">x</button>`);

function open(id: string) {
  const main = el("<main></main>");
  const o = watch(id);
  let stop: Element | null = null;
  return {
    ...o,
    main,
    /** What's been heard since. */
    since: (n: number): string => o.got.slice(n).map((a) => a.text).join(""),
    begin(first: string): { m: Element; p: Element } {
      stop = stopOf(id) ? el(stopOf(id)!) : null;
      const m = el(SHAPES[id]!(`<p>${first}</p>`, true), main);
      return { m, p: m.querySelector("p")! };
    },
    async finish(m: Element): Promise<void> {
      if (id === "claude") m.setAttribute("data-is-streaming", "false");
      if (id === "chatgpt") el(COPY, m);
      stop?.remove();
      await wait(id === "deepseek" ? 7000 : 3000);
    },
    /** Whatever's there now is swapped for these, all of them finished. */
    show(...old: string[]): void {
      main.innerHTML = old.map((x) => SHAPES[id]!(`<p>${x}</p>`, false)).join("");
    },
  };
}
/** A whole answer, `n` letters at a time. Gives back what was heard of it. */
async function answer(on: ReturnType<typeof open>, text: string, n: number): Promise<string> {
  const from = on.got.length;
  const [first, ...rest] = text.match(new RegExp(`[\\s\\S]{1,${n}}`, "g"))!;
  const { m, p } = on.begin(first!);
  await wait(120);
  for (const x of rest) {
    p.append(x);
    await wait(120);
  }
  await on.finish(m);
  return on.since(from);
}
/** The same on every site, and whoever it's wrong on. */
async function wrongOn(sites: readonly string[], heard: (id: string) => Promise<string>, want: string): Promise<string[]> {
  const wrong: string[] = [];
  for (const id of sites) {
    const got = await heard(id);
    if (got !== want) wrong.push(`${id}: ${got}`);
    over();
    fresh();
  }
  return wrong;
}

const TRAIN = "Sure! Here's a short plan for the weekend, with a train in it. Pack light, leave early, and take the slow one. And then home, and then home again.";
const GARDEN = "Sure! Here's a short plan for the garden, which is mostly digging. Start at the wall, work backwards, and then rest. Next week, do it all again.";

describe("a new answer that starts like an old one", () => {
  test("in the same chat, with the old one still there, it's heard whole", async () => {
    for (const n of [12, 40]) {
      expect(await wrongOn(ALL, async (id) => {
        const on = open(id);
        await answer(on, TRAIN, n);
        return answer(on, GARDEN, n);
      }, GARDEN)).toEqual([]);
    }
    for (const same of ["Yes.", "Done. All the tests pass."]) {
      expect(await wrongOn(["claude", "chatgpt"], async (id) => {
        const on = open(id);
        await answer(on, same, 40);
        return answer(on, same, 40);
      }, same)).toEqual([]);
    }
  });
  /** New since 4daf46d. A new chat, "try again", or a question edited and sent again: the old one's gone from the page. */
  test.failing("with the old one gone, a first piece of forty letters is heard as well", async () => {
    expect(await wrongOn(ALL, async (id) => {
      const on = open(id);
      await answer(on, TRAIN, 40);
      on.show();
      await wait(1000);
      return answer(on, GARDEN, 40);
    }, GARDEN)).toEqual([]);
  });
  /** There, "ChatGPT said:" is the first thirteen letters of the twenty-four. */
  test.failing("on chatgpt, a first piece of twelve", async () => {
    const on = open("chatgpt");
    await answer(on, TRAIN, 12);
    on.show();
    await wait(1000);
    expect(await answer(on, GARDEN, 12)).toBe(GARDEN);
  });
  /** New since 4daf46d. No notes and no ending: you're next door, waiting to hear that it's done. */
  for (const id of ["claude", "chatgpt"]) test.failing(`${id}: a short answer that's the same as the last chat's is heard at all`, async () => {
    const on = open(id);
    await answer(on, "Done. All the tests pass.", 40);
    on.show();
    await wait(1000);
    expect(await answer(on, "Done. All the tests pass.", 40)).toBe("Done. All the tests pass.");
  });
  test("edited and sent again, and it says something else: from the first letter", async () => {
    const other = "No, that won't do. Here's another way of looking at it, and this time it's a good one.";
    expect(await wrongOn(ALL, async (id) => {
      const on = open(id);
      on.show("The first answer, short.", "The second answer, also short.", "The third answer.");
      await wait(1000);
      on.main.lastElementChild!.remove();
      on.main.lastElementChild!.remove();
      await wait(400);
      return answer(on, other, 12);
    }, other)).toEqual([]);
  });
});

const SO_FAR = "The answer goes on for a while and then it goes on some more, and ";
const REST = "then it stops there, at last. ";
/** Half an answer, then away from it by `leave`, and back to it as it was. What's heard after leaving. */
async function awayAndBack(id: string, thoughts: string, leave: (on: ReturnType<typeof open>) => Promise<void>): Promise<string> {
  const on = open(id);
  const { m, p } = on.begin("");
  if (thoughts) {
    const box = el('<div class="thinking" data-testid="thinking-block"><p></p></div>', m);
    p.before(box);
    await say(box.firstElementChild!, thoughts, 60);
    box.innerHTML = "<span>Thought for 9s</span>";
    await wait(600);
  }
  await say(p, SO_FAR, 60);
  const n = on.got.length;
  const html = m.outerHTML;
  await leave(on);
  on.main.innerHTML = html;
  await wait(1000);
  const all = on.main.querySelectorAll("p");
  await say(all[all.length - 1]!, REST, 60);
  return on.since(n);
}
describe("away from an answer that's still being written, and back", () => {
  test("by way of an old chat: only what's new", async () => {
    expect(await wrongOn(ALL, (id) => awayAndBack(id, "", async (on) => { on.show("An old answer in an old chat, all of it."); await wait(2000); }), REST)).toEqual([]);
  });
  test("up past eight old answers, on a page that keeps only what's on screen: only what's new", async () => {
    expect(await wrongOn(ALL, (id) => awayAndBack(id, "", async (on) => {
      for (let i = 8; i > 0; i--) { on.show(`Number ${i}, before it.`, `Number ${i}, an old answer from last week.`); await wait(300); }
    }), REST)).toEqual([]);
  });
  /** New since 4daf46d: finished ones are remembered too now, in the same eight places, so they push it out. */
  test.failing("up past twelve", async () => {
    expect(await wrongOn(ALL, (id) => awayAndBack(id, "", async (on) => {
      for (let i = 12; i > 0; i--) { on.show(`Number ${i}, before it.`, `Number ${i}, an old answer from last week.`); await wait(300); }
    }), REST)).toEqual([]);
  });
  /** It's known by its first twenty-four letters, taken once. Those were a thought, and the thought has folded away. */
  test.failing("one that thought out loud first: only what's new", async () => {
    expect(await wrongOn(ALL, (id) => awayAndBack(id, "Let me see what they could mean by that, exactly. ", async (on) => { on.show("An old answer in an old chat, all of it."); await wait(2000); }), REST)).toEqual([]);
  });
  /** The same thing without anybody leaving: the page draws the message again. */
  test.failing("or the page draws it again where it is", async () => {
    expect(await wrongOn(["claude", "chatgpt"], (id) => awayAndBack(id, "Let me see what they could mean by that, exactly. ", async () => {}), REST)).toEqual([]);
  });
  /** `ABSENT`. An agent can be at it for half an hour. */
  test.failing("eleven minutes later: only what's new", async () => {
    expect(await wrongOn(ALL, (id) => awayAndBack(id, "", async (on) => { on.show("An old answer in an old chat, all of it."); await wait(11 * 60_000); }), REST)).toEqual([]);
  }, 60_000);
  test.failing("chatgpt: tried again in the same place, done, and then the page draws it again: still old", async () => {
    const on = open("chatgpt");
    const { m, p } = on.begin("The first ");
    await say(p, "answer, which was not very good at all.", 60);
    await on.finish(m);
    m.lastElementChild!.remove();
    const stop = el(stopOf("chatgpt")!);
    p.textContent = "";
    await wait(1500);
    await say(p, "A second go, and a rather better one than that.", 60);
    const html = m.outerHTML;
    el(COPY, m);
    await wait(600);
    const n = on.got.length;
    on.main.innerHTML = html;
    await wait(60);
    el(COPY, on.main.firstElementChild!);
    await wait(1000);
    stop.remove();
    await wait(3000);
    expect(on.since(n)).toBe("");
  });
});

describe("old answers", () => {
  test("flicking through old chats, and out of one that's being written into an old one: silence", async () => {
    expect(await wrongOn(ALL, async (id) => {
      const on = open(id);
      for (let i = 0; i < 12; i++) {
        on.show(`Chat ${i % 4}, answer one.`, `Sure! Here's what chat ${i % 4} said, at some length.`);
        await wait(i % 3 ? 300 : 2500);
      }
      expect(on.log).toEqual([]);
      const { p } = on.begin("Something new ");
      await say(p, "is being said here, and it isn't over ", 60);
      const n = on.got.length;
      on.show("An old answer in an old chat, which nobody asked to hear.");
      await wait(8000);
      return on.since(n);
    }, "")).toEqual([]);
  });
  test("more of them loading in above, a few at a time, while you scroll up: silence, and the new one isn't disturbed", async () => {
    expect(await wrongOn(ALL, async (id) => {
      const on = open(id);
      on.show("The last thing it said, last night.");
      await wait(500);
      const { p } = on.begin("");
      const n = on.got.length;
      const reading = say(p, SO_FAR, 60);
      for (let i = 0; i < 6; i++) {
        for (let k = 0; k < 3; k++) {
          const box = document.createElement("div");
          box.innerHTML = SHAPES[id]!(`<p>Older still, number ${i * 3 + k}, from last month.</p>`, false);
          on.main.prepend(box.firstElementChild!);
        }
        await wait(100);
      }
      await reading;
      await wait(100);
      return on.since(n);
    }, SO_FAR)).toEqual([]);
  });
});

describe("stop", () => {
  const believed = (label: string): boolean => isStop(el(`<button aria-label="${label}">x</button>`));
  test("the ways these pages say it, and the things that aren't it", () => {
    for (const x of ["Stop response", "Stop streaming", "Stop generating response", "Stop generation", "Stop model response", "Stop research", "Stop"]) expect([x, believed(x)]).toEqual([x, true]);
    for (const x of ["Stop recording", "Stop dictation", "Stop reading aloud", "Stop sharing", "Stop screen share", "Stop playback", "Stop voice mode"]) expect([x, believed(x)]).toEqual([x, false]);
  });
  /** These were believed before 4daf46d. I'm sure of what it does with them, and less sure which page says which. */
  test.failing("the same thing in german, swedish, or behind a picture", () => {
    expect(["Antwort stoppen", "Stoppen", "Stoppa svar", "■ Stop generating", "Click to stop generating"].filter((x) => !believed(x))).toEqual([]);
  });
  test.failing("a camera, a caption, a speech or a plan to give up smoking isn't a reply being written", () => {
    expect(["Stop video", "Stop camera", "Stop microphone", "Stop transcription", "Stop speech", "Stop smoking in thirty days"].filter(believed)).toEqual([]);
  });
  test.failing("gemini in german: nine seconds of looking something up isn't an ending", async () => {
    const o = watch("gemini");
    const stop = el('<button aria-label="Antwort stoppen">x</button>');
    const p = el("<model-response><p></p></model-response>").querySelector("p")!;
    await say(p, SO_FAR, 60);
    await wait(9000);
    await say(p, "after looking it up, it turns out that it was a Tuesday.", 60);
    stop.remove();
    await wait(8000);
    expect(o.log).toEqual(["begin", "done"]);
  });
});

describe("something you can type in", () => {
  const tell = async (html: string): Promise<string> => {
    const o = watch("claude");
    const m = el(html);
    await say(m.querySelector("p")!, SO_FAR);
    return o.text();
  };
  test("next to the answer isn't the answer, and a part that says it's not for typing in is", async () => {
    expect(await tell('<main><div data-is-streaming="true"><p></p></div><div contenteditable="plaintext-only">what i am typing</div></main>')).toBe(SO_FAR);
    over(); fresh();
    expect(await tell('<main><div data-is-streaming="true"><div contenteditable="false"><p></p></div></div></main>')).toBe(SO_FAR);
  });
  /** I know of no page among the nine that does this. `note` looks all the way up, `fresh` and `lengthOf` only as far as the reply. */
  test.failing("around the whole page: the first word is heard and then nothing. All or none", async () => {
    expect(["", SO_FAR]).toContain(await tell('<main contenteditable="true"><div contenteditable="false" data-is-streaming="true"><p></p></div></main>'));
  });
});
