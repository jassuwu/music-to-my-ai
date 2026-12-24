import { afterAll, describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agents } from "../../src/listen/agents";
import { Follow } from "../../src/listen/follow";
import { land } from "../../src/listen/landing";
import { Doors, serve } from "../../src/listen/serve";
import { Markdown } from "../../src/read/markdown";
import { Reader } from "../../src/read/reader";

const root = mkdtempSync(join(tmpdir(), "review2-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const line = (text: string, stop = "tool_use"): string => `${JSON.stringify({ type: "assistant", timestamp: new Date().toISOString(), message: { stop_reason: stop, content: [{ type: "text", text }] } })}\n`;
function place(name: string): { home: string; file: string; said: string[]; follow: Follow } {
  const home = join(root, name);
  mkdirSync(join(home, "projects", "p"), { recursive: true });
  const said: string[] = [];
  const follow = new Follow({ claude: home, codex: join(root, "none") }, { land: (_k, _t, _p, h) => void said.push(...h.flatMap((x) => ("text" in x ? [x.text] : []))), status() {}, lost() {} });
  return { home, file: join(home, "projects", "p", "s.jsonl"), said, follow };
}
function people(): { agents: Agents; until(t: number): void; doing(): unknown[] } {
  let t = 0;
  let due: { at: number; fn: () => void }[] = [];
  const agents = new Agents(() => {}, { now: () => t, later: (s, fn) => void due.push({ at: t + s, fn }) });
  return {
    agents,
    until(to) { t = to; const now = due.filter((d) => d.at <= t); due = due.filter((d) => d.at > t); for (const d of now) d.fn(); },
    doing: () => (agents.hello() as any).agents.map((a: any) => a.doing),
  };
}

describe("7. nobody's forgotten, and nothing's held open", () => {
  test("five hours into one command it's still there", () => {
    const p = people();
    p.agents.land("k", "claude", "", [{ what: "ran", text: "make world" }]);
    for (let h = 1; h <= 5; h++) { p.until(h * 3600); p.agents.sweep(); }
    expect(p.doing()).toEqual(["tool"]);
  });
  test("a page that leaves, politely or not, lets go of its stream", async () => {
    const doors = new Doors(() => ({ t: "hello", made: true, agents: [] }));
    const s = serve(0, doors, new Map());
    const open = (): number => (doors as any).open.size;
    try {
      const sockets = Array.from({ length: 20 }, () => connect(s.port!, "127.0.0.1").on("error", () => {}));
      for (const c of sockets) c.write(`GET /feed HTTP/1.1\r\nHost: localhost:${s.port}\r\n\r\n`);
      await Bun.sleep(100);
      expect(open()).toBe(20);
      for (const [i, c] of sockets.entries()) if (i % 2) c.destroy(); else c.end();
      await Bun.sleep(100);
      doors.beat();
      await Bun.sleep(100);
      expect(open()).toBe(0);
    } finally {
      await s.stop(true);
    }
  });
});

describe("8. a note about a process", () => {
  const note = (home: string, pid: number, days: number): void => {
    mkdirSync(join(home, "sessions"), { recursive: true });
    const f = join(home, "sessions", `${pid}.json`);
    writeFileSync(f, JSON.stringify({ pid, sessionId: "s", status: "waiting", waitingFor: "permission prompt" }));
    utimesSync(f, Date.now() / 1000 - days * 86400, Date.now() / 1000 - days * 86400);
  };
  const after = (home: string): unknown[] => {
    const p = people();
    const follow = new Follow({ claude: home, codex: join(root, "none") }, p.agents);
    for (const t of [0, 5, 3600, 86400]) { follow.sweep(); follow.ask(); p.until(t + 1); p.agents.sweep(); }
    return p.doing();
  };
  test("that's gone is nobody", () => {
    const home = join(root, "gone");
    note(home, Bun.spawnSync(["true"]).pid, 3);
    expect(after(home)).toEqual([]);
  });
  test("whose number is something else's now is nobody", () => {
    const other = Bun.spawn(["sleep", "20"]); // started today. the note's three days old.
    try {
      const home = join(root, "reused");
      note(home, other.pid, 3);
      expect(after(home)).toEqual([]); // "one is waiting for you", for as long as `sleep` lives
    } finally {
      other.kill();
    }
  });
});

describe("following", () => {
  test("links to nowhere, to itself and to a folder that says it's a transcript don't trip it", () => {
    const p = place("links");
    symlinkSync(p.home, join(p.home, "projects", "loop"));
    symlinkSync("/nowhere", join(p.home, "projects", "p", "gone.jsonl"));
    mkdirSync(join(p.home, "projects", "p", "folder.jsonl"));
    p.follow.sweep();
    writeFileSync(p.file, line("hello."));
    p.follow.sweep();
    p.follow.sweep();
    expect(p.said).toEqual(["hello."]);
  });
  test("a file that's rotated is read from its top", () => {
    const p = place("rotated");
    writeFileSync(p.file, line("old. ".repeat(50)));
    p.follow.sweep();
    appendFileSync(p.file, line("one."));
    p.follow.poll();
    p.follow.sweep();
    p.follow.sweep();
    renameSync(p.file, `${p.file}.1`);
    writeFileSync(p.file, line("two."));
    p.follow.poll();
    expect(p.said).toEqual(["one.", "two."]);
  });
  test("five thousand transcripts are under two percent of a core", () => {
    const p = place("many");
    for (let i = 0; i < 5000; i++) {
      const d = join(p.home, "projects", `p${i % 50}`);
      if (i < 50) mkdirSync(d);
      writeFileSync(join(d, `s${i}.jsonl`), "{}\n");
    }
    let clock = Date.now();
    const follow = new Follow({ claude: p.home, codex: join(root, "none") }, { land() {}, status() {}, lost() {} }, () => clock);
    follow.sweep();
    clock += 2 * 3600_000;
    const cost = (fn: () => void, n: number): number => { const a = process.cpuUsage(); for (let i = 0; i < n; i++) fn(); const b = process.cpuUsage(a); return (b.user + b.system) / 1000 / n; };
    expect(cost(() => follow.sweep(), 10) / 2500 + cost(() => follow.poll(), 40) / 120).toBeLessThan(0.02);
  });
  test("it only reads", () => {
    const p = place("read");
    writeFileSync(p.file, line("x"));
    const { mtimeMs, size } = statSync(p.file);
    p.follow.sweep();
    p.follow.ask();
    expect([statSync(p.file).mtimeMs, statSync(p.file).size]).toEqual([mtimeMs, size]);
  });
});

test("10. nothing odd freezes it", () => {
  const odd = ["=", "_", "*", " ", "\t", "\n", "](", "[", "| ", "\u201d", "。", ".", "a.", "1", "> ", "#", "- ", "`", "\u00a0", "\u3042"];
  const slow: string[] = [];
  const time = (what: string, limit: number, fn: () => void): void => { const t = performance.now(); fn(); const ms = performance.now() - t; if (ms > limit) slow.push(`${what}: ${ms.toFixed(0)} ms`); };
  for (const c of odd) {
    const big = `${c.repeat(100_000 / c.length)}x`;
    for (const at of ["prose", "code", "tool"] as const) {
      time(`${JSON.stringify(c)} ${at} at once`, 250, () => new Reader("s").read({ at: 0, text: big, place: at, block: 1, level: 0, ordinal: 0 }));
      time(`${JSON.stringify(c)} ${at} in fours`, 3000, () => { const r = new Reader("s"); for (let i = 0; i < 12_000; i += 4) r.read({ at: 0, text: big.slice(i, i + 4), place: at, block: 1, level: 0, ordinal: 0 }); });
    }
    time(`${JSON.stringify(c)} markdown`, 500, () => new Markdown().write(0, `${big.slice(0, 20_000)}\n`));
    time(`${JSON.stringify(c)} landing`, 500, () => land([{ what: "said", text: big.repeat(10) }, { what: "ran", text: big.repeat(10) }, { what: "wrote", text: big.repeat(10) }], "s", 1));
  }
  expect(slow).toEqual([]);
});
