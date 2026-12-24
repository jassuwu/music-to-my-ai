import { rng } from "../music/rng";
import type { Agents, Clock } from "./agents";
import type { Happening } from "./transcripts";

/**
 * Nobody real. For trying it, and for looking at it without opening anything.
 * The sizes and waits are like the ones I measured: a message every eight
 * seconds or so, a sentence or two of text, a tool or three behind it.
 */
const SAID = [
  "right, that's the bug. the timer starts before the file is open.",
  "i'll read the config first, then the two places that use it.",
  "there are three ways to do this, and two of them are worse.",
  "found it. the test passes on its own and fails with the others, so something is left behind between them.",
  "that worked. now the same thing for the other half, which is mostly the same but backwards.",
  "the lock is taken twice. once is enough.",
  "here's what i'd change:\n\n1. open the file before the timer\n2. let go of the lock on the way out\n3. say so when it fails",
  "this is older than it looks. nothing calls it any more, so i'm taking it out. " +
    "the only thing that still mentioned it was a comment, and the comment was wrong. ".repeat(5) +
    "it's four files smaller now.",
  "one more look at the logs, and then i'll run everything again.",
];
const DONE = [
  "done. both tests pass, and it's a little faster than it was.",
  "that's everything. the old way still works, it just says it's old.",
  "fixed, and there's a test for it now so it stays fixed.",
];
const ASKED = ["it works either way. do you want the short one or the one that explains itself?", "there's an older copy of this next door. should i change that one too?"];
const RAN = ["bun test", "git diff --stat", "ls src", "grep -rn timer src", "cat config.json"];
const WROTE = [
  "export function open(path) {\n  const file = read(path);\n  if (!file) {\n    return null;\n  }\n  start(file);\n  return file;\n}",
  "test(\"it lets go\", () => {\n  const lock = take();\n  lock.done();\n  expect(lock.held).toBe(false);\n});",
  "for (const row of rows) {\n  if (row.old) continue;\n  for (const cell of row.cells) {\n    if (cell.empty) {\n      cell.fill(0);\n    }\n  }\n}\nreturn rows;".repeat(4),
];
const THOUGHT = "maybe it's the order they run in. or the clock. ";

/** Where they'd be working, if they were. */
export const demoFolder = (key: string): string => ["kitchen", "garden", "attic", "shed", "cellar", "porch"][(parseInt(key.split(" ")[2] ?? "") || 0) % 6]!;

export function demo(agents: Agents, clock: Clock, many = 3, seed = 4): void {
  const r = rng(seed);
  const one = <T>(of: readonly T[]): T => of[Math.floor(r() * of.length)]!;
  const wait = (middle: number): number => middle * Math.exp((r() + r() + r() - 1.5) * 1.1);

  const turn = (key: string, parent: string, left: number, then: () => void): void => {
    const say = (h: Happening[]): void => agents.land(key, "claude", parent, h);
    if (left === 0) {
      const asks = !parent && r() < 0.25;
      say([{ what: "thought", text: THOUGHT }, { what: "said", text: asks ? one(ASKED) : one(DONE) }, { what: "finished" }]);
      return then();
    }
    const h: Happening[] = [];
    if (r() < 0.7) h.push({ what: "thought", text: THOUGHT.repeat(1 + Math.floor(r() * 20)) });
    if (r() < 0.55) h.push({ what: "said", text: one(SAID) });
    if (r() < 0.35) h.push({ what: "wrote", text: one(WROTE) });
    else for (let i = 0, n = 1 + Math.floor(r() * 2.4); i < n; i++) h.push({ what: "ran", text: one(RAN) });
    say(h);
    const on = (): void => {
      say([{ what: "busy" }]);
      clock.later(wait(6), () => turn(key, parent, left - 1, then));
    };
    if (!parent && r() < 0.05) {
      // Wants a yes. Gets one, after a while.
      clock.later(1.6, () => agents.status(key, "waiting"));
      clock.later(1.6 + wait(9), on);
    } else clock.later(wait(1.6), on);
  };

  const work = (key: string): void => {
    turn(key, "", 3 + Math.floor(r() * 7), () => clock.later(wait(22), () => work(key)));
    if (r() < 0.4) clock.later(wait(5), () => turn(`${key} helper ${Math.floor(r() * 2)}`, key, 2 + Math.floor(r() * 5), () => {}));
  };
  for (let i = 0; i < many; i++) clock.later(0.8 + i * wait(4), () => work(`made up ${i}`));
}
