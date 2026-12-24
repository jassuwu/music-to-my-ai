import { afterAll, describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Gesture, Note, ReplyEvent, Stroke } from "../src/core/types";
import { CHOICES } from "../src/directions";
import { Agents, word, type Clock } from "../src/listen/agents";
import { demo } from "../src/listen/demo";
import { plain, type Feed } from "../src/listen/feed";
import { Follow } from "../src/listen/follow";
import { land, MOST, SPAN } from "../src/listen/landing";
import { lines, near, type Seen } from "../src/listen/room";
import { allowed, Doors, serve } from "../src/listen/serve";
import { codexOwner, read, type Happening } from "../src/listen/transcripts";
import { House } from "../src/stage/house";

// Everything in here is made up. The shapes are real, the words are not.

/** Time that only moves when told to. */
class Time implements Clock {
  t = 0;
  private n = 0;
  private due: { at: number; n: number; fn: () => void }[] = [];
  now = (): number => this.t;
  later = (s: number, fn: () => void): void => void this.due.push({ at: this.t + s, n: this.n++, fn });
  until(t: number): void {
    for (;;) {
      this.due.sort((a, b) => a.at - b.at || a.n - b.n);
      if (!this.due[0] || this.due[0].at > t) break;
      const next = this.due.shift()!;
      this.t = next.at;
      next.fn();
    }
    this.t = t;
  }
}
const dice = (): (() => number) => {
  let d = 7;
  return () => (d = (d * 16807) % 2147483647) / 2147483647;
};
function hearing(): { agents: Agents; time: Time; out: { at: number; m: Feed }[]; events: (id?: string) => (ReplyEvent & { when: number })[]; doing: (name: string) => string | undefined } {
  const time = new Time();
  const out: { at: number; m: Feed }[] = [];
  const agents = new Agents((m) => out.push({ at: time.t, m }), time, dice());
  return {
    agents, time, out,
    events: (id) => out.flatMap(({ at, m }) => (m.t === "event" && (!id || m.id === id) ? [{ ...m.event, when: at }] : [])),
    doing: (name) => out.flatMap(({ m }) => (m.t === "agent" && m.agent.name === name ? [m.agent.doing] : [])).pop(),
  };
}

const NOW = "2030-01-02T03:04:05.000Z";
const message = (stop: string, ...content: object[]): object => ({ type: "assistant", timestamp: NOW, message: { role: "assistant", stop_reason: stop, content } });
const said = (text: string): Happening => ({ what: "said", text });
const long = "a sentence of quite an ordinary length goes here. ".repeat(30);
const strokes = (h: Happening[]): readonly { after: number; stroke: Stroke }[] => land(h, "a1.1", 3).strokes;

describe("reading a line", () => {
  test("claude code: thinking, talking, editing, running, asking, finishing", () => {
    const what = (o: object): string[] => read("claude", o).map((h) => h.what);
    expect(what(message("tool_use", { type: "thinking", thinking: "hm" }))).toEqual(["thought"]);
    expect(what(message("tool_use", { type: "text", text: "right" }))).toEqual(["said"]);
    expect(read("claude", message("tool_use", { type: "tool_use", name: "Edit", input: { file_path: "/x", old_string: "a", new_string: "b" } }))).toEqual([{ what: "wrote", text: "b" }]);
    expect(what(message("tool_use", { type: "tool_use", name: "Bash", input: { command: "ls" } }))).toEqual(["ran"]);
    expect(read("claude", message("tool_use", { type: "tool_use", name: "AskUserQuestion", input: { questions: [{ question: "this one?" }] } }))).toEqual([{ what: "asked", text: "this one?" }]);
    expect(what(message("end_turn", { type: "text", text: "done." }))).toEqual(["said", "finished"]);
    // The thought before the last words carries the same stop reason. It isn't the end.
    expect(what(message("end_turn", { type: "thinking", thinking: "hm" }))).toEqual(["thought"]);
    expect(what({ type: "user", message: { content: [{ type: "tool_result", content: "out" }] } })).toEqual(["busy"]);
    expect(what({ type: "user", isMeta: true, message: { content: "aside" } })).toEqual([]);
    expect(what({ ...message("stop_sequence", { type: "text", text: "no credit" }), isApiErrorMessage: true })).toEqual(["stopped"]);
  });

  test("codex: items once, not again as events", () => {
    const item = (payload: object): Happening[] => read("codex", { type: "response_item", timestamp: NOW, payload });
    const event = (payload: object): Happening[] => read("codex", { type: "event_msg", timestamp: NOW, payload });
    expect(item({ type: "message", role: "assistant", content: [{ type: "output_text", text: "hello" }] })).toEqual([{ what: "said", text: "hello" }]);
    expect(event({ type: "agent_message", message: "hello" })).toEqual([]);
    expect(item({ type: "message", role: "user", content: [{ type: "input_text", text: "you" }] })).toEqual([]);
    expect(item({ type: "reasoning", summary: [{ type: "summary_text", text: "hm" }] })).toEqual([{ what: "thought", text: "hm" }]);
    expect(item({ type: "function_call", name: "exec_command", arguments: "{\"cmd\":\"ls\"}" })[0]!.what).toBe("ran");
    expect(item({ type: "custom_tool_call", name: "apply_patch", input: "*** Begin Patch\n*** Update File: x\n-old\n+new one\n+  new two\n*** End Patch" })).toEqual([{ what: "wrote", text: "new one\n  new two" }]);
    expect(item({ type: "function_call", name: "request_user_input", arguments: "{\"questions\":[{\"question\":\"which?\"}]}" })).toEqual([{ what: "asked", text: "which?" }]);
    expect(event({ type: "task_complete" })).toEqual([{ what: "finished" }]);
    expect(event({ type: "turn_aborted" })).toEqual([{ what: "stopped" }]);
    expect(codexOwner({ type: "session_meta", payload: { id: "k", source: { subagent: { thread_spawn: { parent_thread_id: "p" } } } } })).toEqual({ id: "k", parent: "p" });
    expect(codexOwner({ type: "session_meta", payload: { id: "k", source: "cli" } })).toEqual({ id: "k", parent: "" });
  });

  test("whatever else is in there is nothing", () => {
    for (const x of [null, 3, "x", [], {}, { type: "assistant" }, { type: "assistant", message: { content: "x" } }, { type: "response_item" }, { type: "something-new", message: 1 }]) {
      expect(read("claude", x)).toEqual([]);
      expect(read("codex", x)).toEqual([]);
    }
  });
});

describe("a landing", () => {
  test("is a phrase of about a second, however much landed", () => {
    for (const h of [[said("yes")], [said("one thing. and another, after it.")], [said(long)], [{ what: "thought", text: long } as const, said(long), { what: "wrote", text: "if (a) {\n  b();\n}\n".repeat(80) } as const, { what: "ran", text: "ls" } as const]]) {
      const s = strokes(h);
      expect(s.length).toBeGreaterThan(0);
      expect(s.length).toBeLessThanOrEqual(MOST + 1);
      expect(s[0]!.after).toBe(0);
      expect(s[s.length - 1]!.after).toBeLessThanOrEqual(SPAN + 1e-9);
      for (let i = 1; i < s.length; i++) expect(s[i]!.after).toBeGreaterThan(s[i - 1]!.after);
    }
  });

  test("long text is one weight and its last sentence, and nothing is left out", () => {
    const text = `${long.trim()}\n\nshould i do the other one as well?`;
    const s = strokes([said(text)]).map((x) => x.stroke);
    expect(s[0]!.chars).toBeGreaterThan(1200);
    expect(s.slice(1).every((x) => x.chars < 110)).toBe(true);
    expect(s[s.length - 1]!.stop).toBe("question");
    expect(Math.abs(s.reduce((a, x) => a + x.chars, 0) - text.length)).toBeLessThan(6);
    expect(land([said(text)], "a1.1", 3).asked).toBe(true);
  });

  test("items keep their steps, code keeps its indents, four commands are one tap", () => {
    expect(strokes([said("three:\n\n1. one\n2. two\n3. three")]).map((x) => [x.stroke.place, x.stroke.ordinal])).toEqual([["prose", 0], ["list", 1], ["list", 2], ["list", 3]]);
    const code = strokes([{ what: "wrote", text: "a {\n  b {\n    c\n  }\n}" }]).map((x) => x.stroke);
    expect(code.map((x) => x.indent)).toEqual([0, 1, 2, 1]);
    expect(code.reduce((a, x) => a + x.lines, 0)).toBe(5);
    expect(strokes(Array.from({ length: 4 }, () => ({ what: "ran" as const, text: "ls" }))).length).toBe(1);
  });

  test("carries on counting from where the turn had got to, and keeps only the count", () => {
    const first = land([said("one.")], "a1.1", 3);
    expect(Object.values(first.sofar).every((x) => typeof x === "number")).toBe(true);
    const next = land([said("two.")], "a1.1", 3, first.sofar);
    expect(next.strokes[0]!.stroke.total).toBe(first.sofar.total);
    expect(next.strokes[0]!.stroke.block).toBeGreaterThan(first.strokes[0]!.stroke.block);
  });

  test("a huge one doesn't hold anything up", () => {
    const t = performance.now();
    strokes([{ what: "thought", text: "x".repeat(200_000) }, said("word ".repeat(40_000)), { what: "wrote", text: "x = 1;\n".repeat(40_000) }]);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe("agents", () => {
  test("a turn begins with its first words and comes home after its last", () => {
    const { agents, time, events, doing } = hearing();
    agents.land("k", "claude", "", [{ what: "busy" }]);
    expect(doing("one")).toBe("working");
    time.until(5);
    agents.land("k", "claude", "", [said("on it."), { what: "ran", text: "ls" }]);
    time.until(9);
    agents.land("k", "claude", "", [said("done."), { what: "finished" }]);
    time.until(12);
    const e = events();
    expect(e.map((x) => x.type)).toEqual(["begin", "stroke", "stroke", "stroke", "end"]);
    expect(e[0]!.when).toBe(5);
    expect(e[3]!.when).toBe(9);
    expect(e[4]).toMatchObject({ how: "done", asked: false });
    expect(e[4]!.when).toBeCloseTo(9.35, 2);
    expect(doing("one")).toBe("done");
  });

  test("nothing sounds before it lands, or much after", () => {
    const { agents, time, events } = hearing();
    time.until(3);
    agents.land("k", "claude", "", [{ what: "thought", text: long }, said(long), { what: "ran", text: "ls" }]);
    time.until(20);
    for (const e of events()) {
      expect(e.when).toBeGreaterThanOrEqual(3);
      expect(e.when).toBeLessThanOrEqual(3 + SPAN + 0.01);
    }
  });

  test("a question is your turn, and the answer starts a new one in the same key", () => {
    const { agents, time, events, doing } = hearing();
    agents.land("k", "claude", "", [{ what: "asked", text: "the short one, or the long one?" }]);
    time.until(4);
    expect(events().pop()).toMatchObject({ type: "end", how: "done", asked: true });
    expect(doing("one")).toBe("yours");
    agents.land("k", "claude", "", [{ what: "busy" }]);
    expect(doing("one")).toBe("working");
    agents.land("k", "claude", "", [said("the short one, then.")]);
    time.until(8);
    const begins = events().filter((e) => e.type === "begin") as { stream: string; seed: number }[];
    expect(begins.map((b) => b.stream)).toEqual(["a1.1", "a1.2"]);
    expect(begins[1]!.seed).toBe(begins[0]!.seed);
  });

  test("needing a yes sounds like a question, made of what it wants to do", () => {
    const { agents, time, events, doing } = hearing();
    agents.land("k", "claude", "", [{ what: "ran", text: "rm -r build" }]);
    time.until(0.4);
    agents.status("k", "waiting");
    time.until(6);
    const e = events();
    expect(e.slice(-2)).toMatchObject([{ type: "stroke", stop: "question", chars: 11 }, { type: "end", asked: true }]);
    expect(doing("one")).toBe("yours");
    agents.status("k", "busy");
    expect(doing("one")).toBe("working");
  });

  test("a question that was written down isn't asked twice", () => {
    const { agents, time, events } = hearing();
    agents.land("k", "claude", "", [said("hm.")]);
    agents.status("k", "waiting");
    time.until(0.3);
    agents.land("k", "claude", "", [{ what: "asked", text: "which?" }]);
    time.until(9);
    expect(events().filter((e) => e.type === "end").length).toBe(1);
  });

  test("idle in the middle of a turn is a hand on the strings, but not if it was only slow to finish", () => {
    const a = hearing();
    a.agents.land("k", "claude", "", [said("i'll just")]);
    a.agents.status("k", "idle");
    a.time.until(9);
    expect(a.events().pop()).toMatchObject({ type: "end", how: "stopped" });
    const b = hearing();
    b.agents.land("k", "claude", "", [said("i'll just")]);
    b.agents.status("k", "idle");
    b.time.until(2);
    b.agents.land("k", "claude", "", [said("done."), { what: "finished" }]);
    b.time.until(9);
    expect(b.events().filter((e) => e.type === "end")).toMatchObject([{ how: "done" }]);
  });

  test("helpers are named for who they help, and never come home", () => {
    const { agents, time, out, events } = hearing();
    agents.land("child", "claude", "parent", [said("found it."), { what: "finished" }]);
    agents.land("child too", "claude", "child", [said("me too?"), { what: "finished" }]);
    time.until(5);
    const names = out.flatMap(({ m }) => (m.t === "agent" ? [m.agent] : []));
    expect(new Set(names.map((a) => a.name))).toEqual(new Set(["one", "one's helper", "one's helper 2"]));
    expect(events().filter((e) => e.type === "end")).toMatchObject([{ how: "lost", asked: false }, { how: "lost", asked: false }]);
    expect(out.some(({ m }) => m.t === "event" && m.last)).toBe(false);
  });

  test("one that writes faster than hands is caught up with, not queued up", () => {
    const { agents, time, events } = hearing();
    for (let i = 0; i < 20; i++) agents.land("k", "codex", "", [said("a sentence of an ordinary length, and a little more of it."), { what: "ran", text: "ls" }]);
    time.until(30);
    expect(events().pop()!.when).toBeLessThan(6);
  });

  test("a finished turn and the next one in the same breath are two", () => {
    const { agents, time, events, doing } = hearing();
    agents.land("k", "claude", "", [said("done."), { what: "finished" }, { what: "busy" }]);
    time.until(3);
    expect(events().map((e) => e.type)).toEqual(["begin", "stroke", "end"]);
    expect(doing("one")).toBe("working");
  });

  test("a page that opens late hears how long everyone's been quiet", () => {
    const { agents, time } = hearing();
    agents.land("k", "claude", "", [said("a while ago.")]);
    time.until(300);
    agents.land("l", "claude", "", [said("just now.")]);
    time.until(304);
    expect(agents.hello()).toMatchObject({ agents: [{ name: "one", quiet: 304 }, { name: "two", quiet: 4 }] });
  });

  test("numbers in words, and back in the bag when someone's long gone", () => {
    expect([1, 12, 20, 34, 99].map(word)).toEqual(["one", "twelve", "twenty", "thirty-four", "ninety-nine"]);
    const { agents, time, out } = hearing();
    agents.land("k", "codex", "", [said("hello.")]);
    time.until(3000);
    agents.sweep();
    expect(out.pop()!.m).toEqual({ t: "gone", id: "a1" });
    agents.land("other", "codex", "", [said("hello.")]);
    time.until(3010);
    expect(agents.hello()).toMatchObject({ agents: [{ id: "a2", name: "one" }] });
  });
});

describe("following", () => {
  const root = mkdtempSync(join(tmpdir(), "listen-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const SECRET = "xyzzy";
  const claude = join(root, "claude");
  const codex = join(root, "codex");
  const project = join(claude, "projects", `-${SECRET}-project`);
  const day = join(codex, "sessions", "2030", "01", "02");
  for (const d of [project, join(project, `${SECRET}-session`, "subagents"), join(claude, "sessions"), day]) mkdirSync(d, { recursive: true });
  const main = join(project, `${SECRET}-session.jsonl`);
  const helper = join(project, `${SECRET}-session`, "subagents", `agent-${SECRET}.jsonl`);
  const cdx = join(day, `rollout-${SECRET}.jsonl`);
  const at = Date.parse(NOW);
  const line = (o: object): string => `${JSON.stringify(o)}\n`;
  const text = (words: string, stop = "tool_use", timestamp = NOW): string => line({ ...message(stop, { type: "text", text: words }), timestamp, sessionId: `${SECRET}-session`, cwd: `/Users/${SECRET}` });
  const meta = line({ type: "session_meta", timestamp: NOW, payload: { id: `${SECRET}-codex`, source: "cli", cwd: `/Users/${SECRET}` } });

  const { agents, time, out, events } = hearing();
  const follow = new Follow({ claude, codex }, agents, () => at);
  writeFileSync(main, text(`${SECRET} was here before i was.`));
  writeFileSync(cdx, meta);
  follow.sweep();
  follow.ask();

  test("what was there already is history", () => {
    time.until(1);
    expect(out).toEqual([]);
  });

  test("what's added is heard once, and half a line waits for the rest of it", () => {
    const whole = text(`${SECRET} said this. café, 音楽, and that's all.`);
    const bytes = Buffer.from(whole);
    // Cut in the middle of a letter.
    const cut = bytes.indexOf(Buffer.from("楽")) + 1;
    appendFileSync(main, bytes.subarray(0, cut));
    follow.poll();
    time.until(2);
    expect(events()).toEqual([]);
    appendFileSync(main, bytes.subarray(cut));
    follow.poll();
    follow.poll();
    follow.sweep();
    time.until(4);
    expect(events().filter((e) => e.type === "stroke").reduce((a, e) => a + (e as Stroke).chars, 0)).toBe(`${SECRET} said this. café, 音楽, and that's all. `.length);
  });

  test("a resumed session brings its past with it, and that isn't news", () => {
    const n = events().length;
    const old = new Date(at - 3600_000).toISOString();
    writeFileSync(join(project, `${SECRET}-resumed.jsonl`), text("old news.", "tool_use", old).repeat(400) + text("new news."));
    follow.sweep();
    time.until(6);
    expect(events().slice(n).filter((e) => e.type === "stroke").length).toBe(1);
  });

  test("helpers and codex are found, and know whose they are", () => {
    writeFileSync(helper, text(`${SECRET} is under there.`));
    appendFileSync(cdx, line({ type: "response_item", timestamp: NOW, payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: `${SECRET} again.` }] } }));
    follow.sweep();
    time.until(8);
    const all = agents.hello();
    expect(all.t === "hello" && all.agents.map((a) => a.name).sort()).toEqual(["one", "one's helper", "three", "two"]);
  });

  test("a yes it needs is only in the note about its process", () => {
    const note = join(claude, "sessions", "123.json");
    const now = (status: string, waitingFor?: string, tick = 0): void => {
      writeFileSync(note, JSON.stringify({ pid: 123, sessionId: `${SECRET}-session`, cwd: `/Users/${SECRET}`, status, waitingFor }));
      utimesSync(note, tick, tick);
      follow.ask();
      time.until(time.t + 3);
    };
    writeFileSync(join(claude, "sessions", `123.${SECRET}.key`), SECRET);
    const doing = (): string | undefined => { const h = agents.hello(); return h.t === "hello" ? h.agents.find((a) => a.name === "one")?.doing : undefined; };
    now("busy", undefined, 1);
    now("waiting", "dialog open", 2);
    expect(doing()).not.toBe("yours");
    now("waiting", "permission prompt", 3);
    expect(doing()).toBe("yours");
    now("busy", undefined, 4);
    expect(doing()).toBe("working");
    rmSync(note);
    follow.ask();
    expect(doing()).toBe("stopped");
  });

  test("broken lines, broken files and folders that aren't there say nothing at all", () => {
    const loud: unknown[] = [];
    const was = { log: console.log, error: console.error, warn: console.warn };
    Object.assign(console, { log: (...a: unknown[]) => loud.push(a), error: (...a: unknown[]) => loud.push(a), warn: (...a: unknown[]) => loud.push(a) });
    try {
      appendFileSync(main, `{"type":"assistant","message":{"content":[{"text":"${SECRET}\n${SECRET}\nnull\n[]\n`);
      writeFileSync(join(claude, "sessions", "9.json"), `{"sessionId":"${SECRET}`);
      expect(() => { follow.sweep(); follow.ask(); follow.poll(); }).not.toThrow();
      const nowhere = new Follow({ claude: join(root, "no"), codex: join(root, "nope") }, agents);
      expect(() => { nowhere.sweep(); nowhere.ask(); nowhere.poll(); }).not.toThrow();
    } finally {
      Object.assign(console, was);
    }
    expect(loud).toEqual([]);
  });

  test("it only reads", () => {
    const tree = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? tree(join(dir, d.name)) : [`${join(dir, d.name)} ${statSync(join(dir, d.name)).size} ${statSync(join(dir, d.name)).mtimeMs}`]));
    const before = tree(root);
    follow.sweep();
    follow.poll();
    follow.ask();
    expect(tree(root)).toEqual(before);
  });

  test("no word, name, path or id gets out", () => {
    time.until(time.t + 60);
    const everything = JSON.stringify([out.map((x) => x.m), agents.hello()]);
    expect(out.length).toBeGreaterThan(10);
    expect(everything).not.toContain(SECRET);
    // Not only that word: every string that leaves is one of ours.
    const ours = /^(hello|agent|event|gone|begin|stroke|end|claude|codex|thinking|prose|heading|list|quote|table|code|tool|none|word|clause|line|sentence|question|done|stopped|lost|working|talking|yours|a\d+(\.\d+)?|(one|two|three|four)('s helper( \d+)?)?)$/;
    const strings = (x: unknown): string[] => (typeof x === "string" ? [x] : typeof x === "object" && x !== null ? Object.values(x).flatMap(strings) : []);
    expect(strings(JSON.parse(everything)).filter((s) => !ours.test(s))).toEqual([]);
  });

  test("the wall holds even if something behind it slips", () => {
    const bad = { type: "stroke", stream: SECRET, at: 5, chars: 3, place: SECRET, stop: SECRET, text: SECRET, grain: Number.NaN } as unknown as Stroke;
    expect(JSON.stringify(plain(bad))).not.toContain(SECRET);
    expect(JSON.stringify(plain({ type: "begin", stream: SECRET, from: SECRET, seed: 1, at: 0, cwd: SECRET } as unknown as ReplyEvent))).not.toContain(SECRET);
  });
});

describe("the door", () => {
  const ask = (headers: Record<string, string>, path = "/feed"): boolean => allowed(new Request(`http://localhost:4502${path}`, { headers: { host: "localhost:4502", ...headers } }), 4502);
  test("this page on this mac, and nobody else", () => {
    expect(ask({})).toBe(true);
    expect(ask({ "sec-fetch-site": "same-origin" })).toBe(true);
    expect(ask({ origin: "http://localhost:4502" })).toBe(true);
    expect(ask({ host: "evil.example" })).toBe(false);
    expect(ask({ host: "localhost:4502.evil.example" })).toBe(false);
    expect(ask({ origin: "https://evil.example" })).toBe(false);
    expect(ask({ origin: "https://localhost:4502" })).toBe(false);
    expect(ask({ origin: "null" })).toBe(false);
    expect(ask({ "sec-fetch-site": "cross-site" })).toBe(false);
    expect(ask({ "sec-fetch-site": "same-site" })).toBe(false);
    const link = { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" };
    expect(ask({ ...link, "sec-fetch-dest": "document" }, "/")).toBe(true);
    expect(ask({ ...link, "sec-fetch-dest": "iframe" }, "/")).toBe(false);
    expect(ask({ ...link, "sec-fetch-dest": "document" }, "/feed")).toBe(false);
  });

  test("answers on 127.0.0.1 only, without cors, and streams", async () => {
    const doors = new Doors(() => ({ t: "hello", made: true, agents: [] }));
    const server = serve(0, doors, new Map([["/", "src/listen/page.html"]]));
    try {
      expect(server.hostname).toBe("127.0.0.1");
      const at = `http://127.0.0.1:${server.port}`;
      const page = await fetch(at);
      expect(page.status).toBe(200);
      expect(page.headers.get("access-control-allow-origin")).toBeNull();
      expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect((await fetch(`${at}/feed`, { headers: { origin: "https://evil.example" } })).status).toBe(403);
      expect((await fetch(`${at}/package.json`)).status).toBe(404);
      expect((await fetch(at, { method: "POST" })).status).toBe(405);
      const feed = (await fetch(`${at}/feed`)).body!.getReader();
      const next = async (): Promise<string> => new TextDecoder().decode((await feed.read()).value);
      expect(await next()).toBe('data: {"t":"hello","made":true,"agents":[]}\n\n');
      doors.tell({ t: "gone", id: "a1" });
      expect(await next()).toBe('data: {"t":"gone","id":"a1"}\n\n');
      await feed.cancel();
    } finally {
      await server.stop(true);
    }
  });
});

describe("the room", () => {
  const who = (id: string, over: Partial<Seen> = {}): Seen => ({ id, name: "x", of: null, doing: "talking", spoke: 100, ...over });
  test("helpers are further off, whoever you click is closest, a crowd moves back", () => {
    expect(near(who("a1"), null)).toBeGreaterThan(near(who("a2", { of: "a1" }), null) + 0.4);
    expect(near(who("a1"), "a1")).toBe(1);
    expect(near(who("a2", { of: "a1" }), "a1")).toBeGreaterThan(near(who("a3"), "a1"));
    expect(near(who("a1"), null, 9)).toBeLessThan(near(who("a1"), null, 3));
  });

  test("whoever needs you has a line, and lines stay put", () => {
    const all = [who("a1", { spoke: 90 }), who("a2", { doing: "yours", spoke: 5 }), who("a3", { spoke: 99 }), who("a4"), who("a5", { of: "a1", spoke: 100 })];
    const up = new Set(["a1", "a3"]);
    expect(lines(all, 3, 101, up, null).map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
    expect(lines(all, 9, 101, up, null).map((a) => a.id)).toEqual(["a1", "a5", "a2", "a3", "a4"]);
    expect(lines(all, 3, 101, up, "a5").map((a) => a.id)).toContain("a5");
    expect(lines([who("a1", { spoke: 0 })], 3, 2000, new Set(), null)).toEqual([]);
  });
});

describe.each(CHOICES.map((d) => d.id))("ten minutes with six agents, %s", (id) => {
  const time = new Time();
  const feed: { at: number; m: Feed }[] = [];
  const agents = new Agents((m) => feed.push({ at: time.t, m }), time, dice(), true);
  demo(agents, time, 6);
  time.until(600);
  const composer = CHOICES.find((d) => d.id === id)!.compose(1);
  const house = new House();
  const notes: Note[] = [];
  const spoke = new Map<string, number>();
  const helpers = new Map<string, string | null>();
  let now = 0;
  let voices = 0;
  let owed = 0;
  let heard = 0;
  const take = (g: Gesture[]): void => void notes.push(...g.filter((x): x is Note => x.type === "note"));
  for (const { at, m } of feed) {
    for (; now < Math.min(at, now + 6); now += 0.01) take(composer.tick(now));
    now = Math.max(now, at);
    if (m.t === "agent") helpers.set(m.agent.id, m.agent.of);
    if (m.t !== "event") continue;
    const e = { ...m.event, at } as ReplyEvent;
    if (e.type === "stroke") {
      spoke.set(m.id, at);
      house.look(e.stream, m.last ? 1 : near({ id: m.id, of: helpers.get(m.id) ?? null }, null, [...spoke.values()].filter((t) => at - t < 60).length), at);
    }
    const list = house.admit(e, at, 11);
    if (e.type === "end" && e.how === "done") {
      owed++;
      heard += Math.min(1, list.length);
    }
    voices = Math.max(voices, house.voices);
    for (const x of list) take(composer.hear(x.event, x.scene));
  }
  const onsets = [...new Set(notes.map((n) => Math.round(n.at * 25) / 25))].sort((a, b) => a - b);

  test("is calmer than one chat reply is", () => {
    // One reply on a site is two to three onsets a second for as long as it goes on.
    const minutes = Array.from({ length: 10 }, (_, i) => onsets.filter((t) => t >= i * 60 && t < i * 60 + 60).length).sort((a, b) => a - b);
    expect(minutes[5]!).toBeLessThan(150);
    expect(minutes[9]!).toBeLessThan(190);
    expect(voices).toBeLessThanOrEqual(4);
    let quiet = 0;
    onsets.forEach((t, i) => (quiet += Math.max(0, t - (onsets[i - 1] ?? 0) - 1.5)));
    expect(quiet / 600).toBeGreaterThan(0.25);
  });

  test("still tells you when someone finishes or needs you", () => {
    expect(owed).toBeGreaterThan(20);
    expect(heard / owed).toBeGreaterThan(0.95);
  });

  test("every note is caused by something that had landed", () => {
    const times = new Set(feed.flatMap(({ at, m }) => (m.t === "event" ? [at] : [])));
    expect(notes.filter((n) => !times.has(n.cause) || n.at < n.cause - 1e-6 || n.at - n.cause > 1.6)).toEqual([]);
  });
});
