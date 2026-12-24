import { expect, test } from "bun:test";
import type { Arrival, Stroke } from "../src/core/types";
import { Markdown } from "../src/read/markdown";
import { Reader } from "../src/read/reader";

const say = (pieces: string[], place: Arrival["place"] = "prose"): Stroke[] => {
  const r = new Reader("t");
  return pieces.flatMap((text, i) => r.read({ at: i, text, place, block: 1, level: 0, ordinal: 0 }) ?? []);
};
const stops = (pieces: string[]): string[] => say(pieces).map((s) => s.stop);
const md = (text: string, size = 0): Arrival[] => {
  const m = new Markdown();
  const out: Arrival[] = [];
  const step = size || text.length;
  for (let i = 0; i < text.length; i += step) out.push(...m.write(i, text.slice(i, i + step)));
  return out;
};
/** Blocks as [place, level, ordinal, text], however many pieces they came in. */
const blocks = (list: Arrival[]): [string, number, number, string][] => {
  const map = new Map<number, [string, number, number, string]>();
  for (const a of list) {
    const b = map.get(a.block);
    if (b) b[3] += a.text;
    else map.set(a.block, [a.place, a.level, a.ordinal, a.text]);
  }
  return [...map.values()].map(([p, l, o, t]) => [p, l, o, p === "code" ? t.trim() : t.trim().replace(/ +/g, " ")]);
};

test("full stops, questions, commas", () => {
  expect(stops(["It works", ", mostly.", " Does it?", " Yes!"])).toEqual(["word", "sentence", "question", "sentence"]);
  expect(stops(["one, ", "two"])).toEqual(["clause", "none"]);
});

test("dots that end nothing", () => {
  expect(stops(["use tabs, e.g. "])[0]).toBe("clause");
  expect(stops(["cats vs. "])[0]).toBe("word");
  expect(stops(["version 3.14 of it "])[0]).toBe("word");
  expect(stops(["see example.com/a.b for "])[0]).toBe("word");
  expect(stops(["J. S. Bach "])[0]).toBe("word");
});

test("a sentence that ends in a number still ends", () => {
  expect(stops(["It takes 40. "])[0]).toBe("sentence");
  expect(stops(["That was 1995. "])[0]).toBe("sentence");
});

test("closing marks don't hide the end", () => {
  expect(stops(['He said "no." '])[0]).toBe("sentence");
  expect(stops(["(Is it?) "])[0]).toBe("question");
  expect(stops(["it's **done.** "])[0]).toBe("sentence");
});

test("other scripts have their own full stops", () => {
  expect(stops(["これは簡単です。"])[0]).toBe("sentence");
  expect(stops(["本当ですか？"])[0]).toBe("question");
  expect(stops(["यह हो गया।"])[0]).toBe("sentence");
  expect(stops(["هل هذا صحيح؟"])[0]).toBe("question");
  expect(stops(["一、二"])[0]).toBe("clause");
});

test("begins marks the first text of each sentence, once", () => {
  const s = say(["One", " two.", " Three", " four.", " ", "Five"]);
  expect(s.map((x) => x.begins)).toEqual([true, false, true, false, true]);
});

test("a question is suspected early and confirmed by its mark", () => {
  const s = say(["Would you", " like the", " other one?", " Fine."]);
  expect(s.map((x) => x.asking)).toEqual([true, true, true, false]);
  expect(s[2]!.stop).toBe("question");
});

test("asked is about the last sentence, not any sentence", () => {
  const r = new Reader("t");
  const read = (text: string): unknown => r.read({ at: 0, text, place: "prose", block: 1, level: 0, ordinal: 0 });
  read("Why? Because. ");
  expect(r.end(1, "done").asked).toBe(false);
  read("Shall I?");
  expect(r.end(1, "done").asked).toBe(true);
  read(" Say so");
  expect(r.end(1, "done").asked).toBe(false);
});

test("code is lines and indents, and a question mark in it asks nothing", () => {
  const s = say(["if (a) {\n", "    return a ? b : c;\n", "}\n"], "code");
  expect(s.map((x) => x.lines)).toEqual([1, 1, 1]);
  expect(s.map((x) => x.stop)).toEqual(["line", "line", "line"]);
  expect(s.map((x) => x.indent)).toEqual([0, 2, 0]);
  expect(s.every((x) => !x.asking)).toBe(true);
});

test("indent belongs to the line, even when it arrives in pieces", () => {
  const s = say(["a\n    ", "return", " x\n"], "code");
  expect(s[1]!.indent).toBe(2);
});

test("nothing it gives away contains the words", () => {
  const s = say(["my secret plan is great. "]);
  expect(JSON.stringify(s)).not.toContain("secret");
});

test("a five thousand character lump is one stroke", () => {
  const [s] = say(["word ".repeat(1000)]);
  expect(s!.chars).toBe(5000);
  expect(s!.words).toBe(1000);
});

const DOC = `## A heading

Some prose with \`code\` in it, over
two lines.

1. first
2. second
   - nested
3. third

> quoted

\`\`\`ts
const a = 1;

# not a heading
\`\`\`

| a | b |
|---|---|
| 1 | 2 |

Last one.`;

const WANT: [string, number, number, string][] = [
  ["heading", 2, 0, "A heading"],
  ["prose", 0, 0, "Some prose with code in it, over two lines."],
  ["list", 1, 1, "first"],
  ["list", 1, 2, "second"],
  ["list", 2, 1, "nested"],
  ["list", 1, 3, "third"],
  ["quote", 0, 0, "quoted"],
  ["code", 0, 0, "const a = 1;\n\n# not a heading"],
  ["table", 0, 1, "a b"],
  ["table", 0, 2, "1 2"],
  ["prose", 0, 0, "Last one."],
];

for (const size of [0, 1, 2, 3, 7, 40]) {
  test(`markdown reads the same in pieces of ${size || "everything"}`, () => {
    expect(blocks(md(DOC, size))).toEqual(WANT);
  });
}

for (const size of [0, 1, 2, 3, 7]) {
  test(`two spaces and a new line is a line of verse, in pieces of ${size || "everything"}`, () => {
    const said = md("you wait an hour  \nfor one,\nor two.  \nthen rain.\n\nThe end.", size).map((a) => (a.block === 1 ? a.text : "")).join("");
    expect(said.trim().split("\n").map((l) => l.trim())).toEqual(["you wait an hour", "for one, or two.", "then rain."]);
  });
}

test("thinking is thinking, whatever it looks like", () => {
  const m = new Markdown();
  expect(m.write(0, "- a list?\n", "thinking")[0]!.place).toBe("thinking");
  expect(m.write(1, "The answer.")[0]!.place).toBe("prose");
});
