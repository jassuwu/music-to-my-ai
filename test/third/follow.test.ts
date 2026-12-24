import { afterAll, describe, expect, test } from "bun:test";
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Follow, started } from "../../src/listen/follow";

const root = mkdtempSync(join(tmpdir(), "review3-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let homes = 0;
function home(): string {
  const h = join(root, `h${homes++}`);
  for (const d of ["sessions", "projects/p"]) mkdirSync(join(h, d), { recursive: true });
  return h;
}
const note = (h: string, body: string, at = Date.now()): void => {
  const f = join(h, "sessions", "7.json");
  writeFileSync(f, body);
  utimesSync(f, at / 1000, at / 1000);
};
const GOOD = JSON.stringify({ pid: 7, sessionId: "s", status: "busy" });
/** `born` stands in for `ps`, and is counted. */
function follow(h: string, born: () => number) {
  const said: string[] = [];
  let asked = 0;
  const f = new Follow({ claude: h, codex: join(root, "none") }, { land() {}, status: (_, s) => void said.push(s), lost: () => void said.push("lost") }, Date.now, () => true, () => (asked++, born()));
  return { f, said, asked: () => asked };
}

describe("ps", () => {
  test("is run once for a note, whether it's theirs or a stranger's", () => {
    for (const [at, says] of [[Date.now(), ["busy"]], [Date.now() - 1e8, []]] as const) {
      const h = home();
      note(h, GOOD, at);
      const o = follow(h, () => Date.now() - 1000);
      for (let i = 0; i < 100; i++) o.f.ask();
      expect(o.asked()).toBe(1);
      expect(o.said).toEqual([...says]);
    }
  });
  /** Every 700 ms for as long as that process lives. It's 2 ms when `ps` is well, and two seconds of nothing else when it isn't. */
  for (const [what, body] of [["empty", ""], ["cut short", '{"pid":7,"sess'], ["without a session in it", '{"pid":7,"status":"busy"}']] as const)
    test.failing(`is run once for a note that's ${what}`, () => {
      const h = home();
      note(h, body);
      const o = follow(h, () => 0);
      for (let i = 0; i < 100; i++) o.f.ask();
      expect(o.asked()).toBeLessThan(3);
    });
  test("whatever it prints, or if it isn't there, or never answers, a real session isn't lost", () => {
    const dir = join(root, "bin");
    mkdirSync(dir);
    const { PATH } = process.env;
    const pretend = (script: string): void => {
      writeFileSync(join(dir, "ps"), `#!/bin/sh\n${script}\n`);
      chmodSync(join(dir, "ps"), 0o755);
    };
    try {
      expect(Math.abs(started(process.pid) - (Date.now() - process.uptime() * 1000))).toBeLessThan(2000);
      process.env.PATH = `${dir}:${PATH}`;
      pretend("echo 'Thu Dec  4 07:38:21 2026'");
      expect(started(1)).toBe(Date.UTC(2026, 11, 4, 7, 38, 21));
      for (const odd of ["echo", "echo 'ps: no such thing' >&2; exit 1", "echo '4 dec. 2026, 07 h 38'"]) {
        pretend(odd);
        expect(started(1)).toBeNaN();
      }
      pretend("sleep 20");
      const t = performance.now();
      expect(started(1)).toBeNaN();
      expect(performance.now() - t).toBeLessThan(4000);
      process.env.PATH = "/nowhere";
      expect(started(1)).toBeNaN();
    } finally {
      process.env.PATH = PATH;
    }
    const h = home();
    note(h, GOOD);
    const o = follow(h, () => NaN);
    o.f.ask();
    expect(o.said).toEqual(["busy"]);
  }, 20_000);
});

describe("clocks", () => {
  const now = Date.now();
  test("a note written in the second it started, one picked up again, and a clock that was behind", () => {
    for (const born of [now + 999, now - 1000, now - 3600_000]) {
      const h = home();
      note(h, GOOD, now);
      const o = follow(h, () => born);
      o.f.ask();
      expect(o.said).toEqual(["busy"]);
    }
  });
  /** Rare: a clock an hour fast when it started, then put right. It's a stranger until the hour's up. */
  test.failing("a clock that was fast when it started, and has been put right since", () => {
    const h = home();
    const o = follow(h, () => now + 3600_000);
    for (let i = 0; i < 10; i++) {
      note(h, GOOD, now + i * 120_000);
      o.f.ask();
    }
    expect(o.said).toEqual(["busy"]);
  });
});

/** Nothing I know of writes transcripts this way. If something does, the last two and a half minutes are said again. */
test.failing("a transcript rewritten through a temporary file, a line shorter, isn't read out again", () => {
  const h = home();
  const file = join(h, "projects", "p", "s.jsonl");
  const line = (text: string): string => `${JSON.stringify({ type: "assistant", timestamp: new Date().toISOString(), message: { stop_reason: "tool_use", content: [{ type: "text", text }] } })}\n`;
  const said: string[] = [];
  const f = new Follow({ claude: h, codex: join(root, "none") }, { land: (_k, _t, _p, all) => void said.push(...all.flatMap((x) => ("text" in x ? [x.text] : []))), status() {}, lost() {} });
  writeFileSync(file, line("one.") + line("two.") + line("three."));
  f.sweep();
  appendFileSync(file, line("four."));
  f.poll();
  writeFileSync(`${file}.tmp`, line("one.") + line("two.") + line("four."));
  renameSync(`${file}.tmp`, file);
  f.poll();
  expect(said).toEqual(["four."]);
});
