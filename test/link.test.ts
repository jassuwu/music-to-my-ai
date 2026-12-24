import { describe, expect, test } from "bun:test";
import { link, MOST, opened, pasted, trim } from "../site/link";

const typed = (text: string, gap = 0.12) => [...text].map((c, i) => ({ at: 40 + i * gap, text: c }));

describe("a link that plays what you typed", () => {
  test("comes back as it was, in your own time", () => {
    const pieces = typed("hello, ça va? 雨 🌧");
    const back = opened(link(pieces))!;
    expect(back.pieces.map((p) => p.text).join("")).toBe("hello, ça va? 雨 🌧");
    back.pieces.forEach((p, i) => expect(p.at).toBeCloseTo(pieces[i]!.at - 40, 1));
    expect(back.end.how).toBe("done");
  });

  test("nobody sits through a long pause", () => {
    const back = opened(link([{ at: 0, text: "one" }, { at: 90, text: "two" }]))!;
    expect(back.pieces[1]!.at).toBe(1.5);
  });

  test("it all goes after the #, in letters an address can hold", () => {
    expect(link(typed("a?b/c+d=&#"))).toMatch(/^#say=[\w-]+$/);
  });

  test("a full box still fits in a message", () => {
    expect(link(typed("x".repeat(180))).length).toBeLessThan(800);
    expect(opened(link(pasted("word ".repeat(400)).pieces))).not.toBeNull();
  });

  test("anything else is nothing, not a crash", () => {
    const good = link(typed("hello"));
    for (const bad of ["", "#get", "#say=", "#say=!!!", good.slice(0, -2), good.slice(0, 7), `#say=${"A".repeat(50)}`, `#say=${"_".repeat(400)}`, `#say=${"A".repeat(MOST * 9)}`, link(typed("   ")), link([{ at: 0, text: "x".repeat(MOST + 1) }])]) expect(opened(bad)).toBeNull();
    for (let i = 0; i < 3000; i++) {
      const junk = Array.from({ length: 1 + (i % 60) }, (_, k) => String.fromCharCode(33 + ((i * 7919 + k * 104729) % 93))).join("");
      const r = opened(`#say=${junk}`);
      if (r) expect(r.pieces.map((p) => p.text).join("").length).toBeLessThanOrEqual(MOST);
    }
  });
});

describe("a block of text", () => {
  test("is cut between words, not in one", () => {
    const long = "windows and bridges ".repeat(200);
    const cut = trim(long);
    expect(cut.length).toBeLessThanOrEqual(MOST);
    expect(long.startsWith(cut)).toBe(true);
    expect(cut).toMatch(/(windows|and|bridges)$/);
  });

  test("arrives like a reply, all of it, in under half a minute", () => {
    for (const n of [5, 40, 260]) {
      const text = trim("some words here ".repeat(n));
      const r = pasted(text);
      expect(r.pieces.map((p) => p.text).join("")).toBe(text);
      expect(r.pieces.length).toBeGreaterThan(3);
      expect(r.end.at).toBeLessThan(30);
    }
  });
});
