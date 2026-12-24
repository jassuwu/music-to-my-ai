import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Window } from "happy-dom";
import type { Gesture, Note, ReplyEvent, Stroke } from "../src/core/types";
import { CHOICES } from "../src/directions";
import { Agents, word, type Clock, type Status } from "../src/listen/agents";
import { demo } from "../src/listen/demo";
import { agent, plain, type Feed } from "../src/listen/feed";
import { Follow, TURNS } from "../src/listen/follow";
import { land, MOST, SPAN } from "../src/listen/landing";
import { arrange, lay, rowsOf, type Space } from "../src/listen/lay";
import { Pace, SETTLE, type Ticker } from "../src/listen/pace";
import { ago, headline, near, sentence, type Seen } from "../src/listen/room";
import { allowed, Doors, serve, spot } from "../src/listen/serve";
import { codexOwner, folderIn, read, type Happening } from "../src/listen/transcripts";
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

  test("numbers in words, and nobody gets someone else's", () => {
    expect([1, 12, 20, 34, 99, 120].map(word)).toEqual(["one", "twelve", "twenty", "thirty-four", "ninety-nine", "120"]);
    expect(agent({ id: "a120", name: "120's helper 2", of: "a1", doing: "done" }).name).toBe("120's helper 2");
    const { agents, time, out } = hearing();
    agents.land("k", "codex", "", [said("hello."), { what: "finished" }]);
    agents.land("h", "codex", "k", [said("me too."), { what: "finished" }]);
    time.until(9 * 3600);
    agents.sweep();
    agents.sweep();
    expect(out.slice(-2).map((x) => x.m)).toEqual([{ t: "gone", id: "a2" }, { t: "gone", id: "a1" }]);
    agents.land("other", "codex", "", [said("hello.")]);
    time.until(9 * 3600 + 10);
    expect(agents.hello()).toMatchObject({ agents: [{ id: "a3", name: "two" }] });
  });

  test("a number is for someone who has done something you'd see", () => {
    const { agents, time, out } = hearing();
    const met: string[] = [];
    agents.onMet = (name, key) => void met.push(`${name} ${key}`);
    agents.status("quiet", "idle");
    agents.status("dialog", "there");
    // Said it was waiting, and had thought better of it before anyone could see.
    agents.status("changed its mind", "waiting");
    time.until(0.2);
    agents.status("changed its mind", "idle");
    time.until(20);
    expect(out).toEqual([]);
    agents.land("child", "claude", "parent", [said("found it.")]);
    agents.land("late", "claude", "", [said("hello.")]);
    time.until(25);
    const names = out.flatMap(({ m }) => (m.t === "agent" ? [m.agent.name] : []));
    expect(new Set(names)).toEqual(new Set(["one", "one's helper", "two"]));
    // The window it runs in is told about each of them once, and not about helpers.
    expect(met).toEqual(["one parent", "two late"]);
  });

  test("whoever is working is there until they've finished, however long it takes", () => {
    const { agents, time, doing } = hearing();
    const who = (): string[] => { const h = agents.hello(); return h.t === "hello" ? h.agents.map((a) => `${a.name} ${a.doing}`) : []; };
    agents.land("k", "codex", "", [said("this takes a while."), { what: "ran", text: "make everything" }]);
    for (const h of [0.2, 1, 3, 5]) {
      time.until(h * 3600);
      agents.sweep();
      expect(who()).toEqual(["one tool"]);
    }
    agents.land("k", "codex", "", [said("there."), { what: "finished" }]);
    time.until(5 * 3600 + 9);
    expect(doing("one")).toBe("done");
    // One whose tool says it's still there is believed for as long as it says so.
    agents.status("c", "busy");
    time.until(40 * 3600);
    agents.sweep();
    expect(who()).toContain("two working");
    // One that nobody has vouched for since yesterday stopped somewhere along the way.
    agents.land("x", "codex", "", [{ what: "ran", text: "make everything" }]);
    time.until(47 * 3600);
    agents.sweep();
    time.until(47 * 3600 + 1);
    expect(doing("three")).toBe("stopped");
  });

  test("someone who was already at it when i came in is at it", () => {
    const { agents, time, doing } = hearing();
    agents.status("k", "busy");
    expect(doing("one")).toBe("working");
    // And done when it's done, even if the end was all there was to see.
    agents.status("k", "idle");
    time.until(9);
    expect(doing("one")).toBe("done");
  });

  test("nobody waits for you after they've gone, or after you've said no", () => {
    const { agents, time, doing } = hearing();
    const asks = (key: string): void => {
      agents.land(key, "claude", "", [{ what: "ran", text: "rm -r build" }]);
      agents.status(key, "waiting");
      time.until(time.t + 6);
    };
    asks("k");
    expect(doing("one")).toBe("yours");
    agents.lost("k");
    expect(doing("one")).toBe("stopped");
    asks("l");
    agents.status("l", "idle");
    time.until(time.t + 6);
    expect(doing("two")).toBe("stopped");
    // It asked out loud and finished. That stays yours until you close it.
    agents.status("m", "busy");
    agents.land("m", "claude", "", [said("shall i?"), { what: "finished" }]);
    agents.status("m", "idle");
    time.until(time.t + 60);
    expect(doing("three")).toBe("yours");
    agents.lost("m");
    expect(doing("three")).toBe("done");
  });

  test("when it stops, whoever was helping stops", () => {
    const { agents, time, doing } = hearing();
    agents.land("k", "claude", "", [said("you take that one.")]);
    agents.land("h", "claude", "k", [said("on it.")]);
    time.until(3);
    agents.lost("k");
    time.until(6);
    expect(doing("one")).toBe("stopped");
    expect(doing("one's helper")).toBe("stopped");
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
  const dead = new Set<number>();
  const follow = new Follow({ claude, codex }, agents, () => at, (pid) => !dead.has(pid));
  /** Long enough for everyone to have had their turn. */
  const look = (): void => { for (let i = 0; i < TURNS; i++) follow.sweep(); };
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
    look();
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
    look();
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
    now("waiting", "permission prompt", 5);
    expect(doing()).toBe("yours");
    // It crashed. The note it left still says it's waiting for you.
    dead.add(123);
    follow.ask();
    expect(doing()).toBe("stopped");
    follow.ask();
    expect(doing()).toBe("stopped");
    rmSync(note);
  });

  test("a note left behind by one that crashed is nobody", () => {
    const old = hearing();
    const gone = Bun.spawnSync(["true"]).pid;
    const home = join(root, "crashed");
    mkdirSync(join(home, "sessions"), { recursive: true });
    const note = (pid: number, sessionId: string): void => writeFileSync(join(home, "sessions", `${pid}.json`), JSON.stringify({ pid, sessionId, status: "waiting", waitingFor: "permission prompt" }));
    note(gone, "crashed");
    // This one is running (it's this test), and pid 1 is somebody else's and still running.
    note(process.pid, "mine");
    note(1, "theirs");
    const here = new Follow({ claude: home, codex: join(root, "nope") }, old.agents);
    for (const t of [1, 3600, 8 * 3600]) { here.sweep(); here.ask(); old.time.until(t); old.agents.sweep(); }
    expect(old.agents.hello()).toMatchObject({ agents: [{ name: "one", doing: "yours" }, { name: "two", doing: "yours" }] });
  });

  test("thousands of old ones cost little, and none of them is missed", () => {
    const home = join(root, "years");
    const heard = new Map<string, number>();
    const told: string[] = [];
    const ears = { land: (key: string, _t: string, parent: string, h: readonly Happening[]) => { if (h.length > 0) heard.set(parent ? `${parent}/${key}` : key, (heard.get(key) ?? 0) + 1); }, status: (key: string, s: Status) => void told.push(`${key} ${s}`), lost: () => {} };
    let wall = Date.now();
    const file = (p: number, s: string): string => join(home, "projects", `p${p}`, `${s}.jsonl`);
    const long = (path: string): void => utimesSync(path, wall / 1000 - 9 * 86400, wall / 1000 - 9 * 86400);
    for (let p = 0; p < 5; p++) {
      mkdirSync(join(home, "projects", `p${p}`), { recursive: true });
      for (let i = 0; i < 40; i++) {
        writeFileSync(file(p, `s${p}-${i}`), "{}\n");
        long(file(p, `s${p}-${i}`));
      }
    }
    mkdirSync(join(home, "sessions"), { recursive: true });
    const here = new Follow({ claude: home, codex: join(root, "nope") }, ears as never, () => wall, () => true);
    const new_ = (words: string): string => line({ ...message("tool_use", { type: "text", text: words }), timestamp: new Date(wall).toISOString() });
    here.sweep();
    // A brand new one, in a folder that was there and in one that wasn't: the next sweep.
    mkdirSync(join(home, "projects", "p9"));
    writeFileSync(file(9, "fresh"), new_("hello."));
    writeFileSync(file(2, "also"), new_("hello."));
    wall += 2500;
    here.sweep();
    expect([...heard.keys()].sort()).toEqual(["also", "fresh"]);
    // Old ones somebody picked up again: every one of them within its turn.
    for (let p = 0; p < 5; p++) for (let i = 0; i < 40; i += 7) appendFileSync(file(p, `s${p}-${i}`), new_("back."));
    for (let i = 0; i < TURNS; i++) { wall += 2500; here.sweep(); }
    expect(heard.size).toBe(2 + 5 * 6);
    // Its process saying hello is quicker than that: the next time i ask.
    appendFileSync(file(1, "s1-3"), new_("back."));
    writeFileSync(join(home, "sessions", "77.json"), JSON.stringify({ sessionId: "s1-3", status: "busy" }));
    here.ask();
    expect(heard.has("s1-3")).toBe(true);
    expect(told).toEqual(["s1-3 busy"]);
    // And its first helper, in a folder that's only just been made, the next sweep.
    mkdirSync(join(home, "projects", "p1", "s1-3", "subagents"), { recursive: true });
    writeFileSync(join(home, "projects", "p1", "s1-3", "subagents", "agent-x.jsonl"), new_("helping."));
    wall += 2500;
    here.sweep();
    expect(heard.has("s1-3/agent-x")).toBe(true);
  });

  test("the window it runs in can say which folder, and nothing in a folder's name can do anything there", () => {
    expect(follow.where(`${SECRET}-session`)).toBe(SECRET);
    expect(follow.where(`${SECRET}-codex`)).toBe(SECRET);
    expect(follow.where("nobody")).toBe("");
    expect(folderIn({ cwd: "/a/b/\u001b[2Jhello\u0007/" })).toBe("[2Jhello");
    expect(folderIn({ payload: { cwd: "/a/c" } })).toBe("c");
    expect(folderIn(null)).toBe("");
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

  test("what broke is said without quoting anyone", () => {
    const mine = (e: unknown): string => spot(e);
    // An error that quotes a transcript, which quotes a file, or a whole stack out of this very folder.
    const src = join(import.meta.dir, "..", "src");
    for (const text of [`Unexpected token in "see plan.ts:12"`, `bad\n    at ${SECRET} (${src}/listen/${SECRET}.ts:12:3)`, `${SECRET}.ts:1`]) {
      const e = new SyntaxError(text);
      expect(mine(e)).toBe("somewhere");
      e.message = "something else";
      expect(mine(e)).toBe("somewhere");
    }
    // One of mine, broken for real.
    let broke: unknown;
    try { new Agents(() => {}, null as never).land("k", "claude", "", [said("x")]); } catch (e) { broke = e; }
    expect(mine(broke)).toMatch(/^listen\/agents\.ts:\d+$/);
    for (const x of [null, "x.ts:3", { stack: "at x.ts:3" }, Object.assign(new Error("x"), { stack: 5 })]) expect(mine(x)).toBe("somewhere");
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
    const server = serve(0, doors, new Map([["/", "src/listen/page.html"]]), (id) => (id === "a2" ? "kitchen" : ""));
    try {
      expect(server.hostname).toBe("127.0.0.1");
      const at = `http://127.0.0.1:${server.port}`;
      const page = await fetch(at);
      expect(page.status).toBe(200);
      expect(page.headers.get("access-control-allow-origin")).toBeNull();
      expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(page.headers.get("content-security-policy")).toContain("connect-src 'self'");
      expect((await fetch(`${at}/feed`, { headers: { origin: "https://evil.example" } })).status).toBe(403);
      expect((await fetch(`${at}/package.json`)).status).toBe(404);
      expect(await (await fetch(`${at}/where?a2`)).text()).toBe("kitchen");
      expect(await (await fetch(`${at}/where?a9`)).text()).toBe("");
      expect((await fetch(`${at}/where?a2`, { headers: { origin: "https://evil.example" } })).status).toBe(403);
      expect((await fetch(`${at}/where?a2`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
      expect((await fetch(at, { method: "POST" })).status).toBe(405);
      const feed = (await fetch(`${at}/feed`)).body!.getReader();
      const next = async (): Promise<string> => new TextDecoder().decode((await feed.read()).value);
      expect(await next()).toBe('retry: 1000\ndata: {"t":"hello","made":true,"agents":[]}\n\n');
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

  const people = (...all: [string, Seen["doing"], number?, string?][]): Seen[] => all.map(([name, doing, spoke = 100, of]) => who(name, { doing, spoke, name: of ? `${of}'s helper` : name, of: of ?? null }));
  const words = (all: Seen[], ...rest: any[]): string[] => (sentence as (...x: any[]) => { words: string }[])(all, 101, null, ...rest).map((l) => l.words);

  test("is a sentence, and the furthest off comes first", () => {
    const all = [who("a1", { name: "one", doing: "code" }), who("a2", { name: "two", doing: "yours" }), who("a3", { name: "three", doing: "done", spoke: 95 }), who("a4", { name: "four", doing: "stopped" }), who("a5", { name: "one's helper", of: "a1", doing: "tool" })];
    expect(words(all)).toEqual(["three is done", "four stopped halfway", "one is writing code", "one's helper is running something", "two is waiting for you"]);
    expect(words([])).toEqual(["nobody yet. i'm listening."]);
  });

  test("someone twelve minutes into a command is still in it", () => {
    const all = [who("a1", { name: "one", doing: "tool", spoke: 100 - 12 * 60 }), who("a2", { name: "two", doing: "done", spoke: 100 - 12 * 60 })];
    expect(words(all)).toEqual(["two is done", "one is still running something"]);
  });

  test("all done, and how long ago", () => {
    const at = (m: number, ...n: string[]): Seen[] => n.map((name, i) => who(`a${i + 1}`, { name, doing: "done", spoke: 101 - m * 60 - i }));
    expect(words(at(12, "one"))).toEqual(["one is done, 12 minutes ago"]);
    expect(words(at(0, "one", "two"))).toEqual(["both are done, just now"]);
    expect(words(at(75, "one", "two", "three"))).toEqual(["all 3 are done, an hour ago"]);
    // The last one to finish is the one that counts, and one that broke isn't done.
    expect(words([...at(12, "one", "two"), who("a9", { name: "nine", doing: "stopped", spoke: 101 - 40 * 60 })])).toEqual(["nine stopped halfway, 40 minutes ago", "the rest are done, 12 minutes ago"]);
    expect([5, 60, 100, 130, 54 * 60, 60 * 60, 3 * 3600].map(ago)).toEqual(["just now", "a minute ago", "2 minutes ago", "2 minutes ago", "54 minutes ago", "an hour ago", "3 hours ago"]);
    // Not while a helper is still at it.
    expect(words([who("a1", { name: "one", doing: "done", spoke: 50 }), who("a2", { name: "one's helper", of: "a1", doing: "code" })])).toEqual(["one is done", "one's helper is writing code"]);
  });

  test("everybody is in exactly one line, however many there are and however little room", () => {
    const does: Seen["doing"][] = ["working", "thinking", "talking", "code", "tool", "yours", "done", "stopped"];
    const em = (x: string): number => x.length * 0.56;
    let r = 5;
    const roll = (n: number): number => (r = (r * 48271) % 2147483647) % n;
    for (let round = 0; round < 400; round++) {
      const tops = 1 + roll(round % 3 ? 14 : 40);
      const all: Seen[] = [];
      for (let i = 1; i <= tops; i++) all.push(who(`a${i}`, { name: word(i), doing: does[roll(8)]!, spoke: 101 - roll(900) }));
      for (let i = 1, n = roll(6); i <= n; i++) all.push(who(`a${tops + i}`, { name: `one's helper ${i}`, of: `a${1 + roll(tops)}`, doing: does[roll(8)]!, spoke: 101 - roll(900) }));
      const picked = roll(3) ? null : `a${1 + roll(tops)}`;
      const space: Space = [{ wide: 1440, tall: 900, top: 50, bottom: 90, side: 108 }, { wide: 1000, tall: 420, top: 44, bottom: 86, side: 75 }, { wide: 700, tall: 900, top: 70, bottom: 120, side: 52 }][round % 3]!;
      const { spots } = arrange(all, 101, picked, new Set(), space, em);
      const counted = spots.flatMap((s) => s.line.who);
      // A helper that's finished has left. Nobody else may be missing, or there twice.
      const there = all.filter((a) => a.of === null || !["done", "stopped"].includes(a.doing) && a.doing !== undefined).map((a) => a.id);
      expect([...counted].sort()).toEqual([...there].sort());
      for (const s of spots) {
        expect(s.x).toBeGreaterThanOrEqual(space.side - 1);
        expect(s.x + s.w).toBeLessThanOrEqual(space.wide - space.side + 1);
        expect(s.y).toBeGreaterThanOrEqual(space.top - 1);
        expect(s.y + s.h).toBeLessThanOrEqual(space.tall - space.bottom + 2);
        expect(s.size).toBeGreaterThan(15);
      }
      // A number on a line is how many it stands for.
      for (const { line } of spots) {
        const n = /^(?:and |all )?(\d+) (?:more|are|stopped)/.exec(line.words)?.[1];
        if (n) expect(line.who.length).toBe(Number(n));
      }
      const big = (kind: string): number[] => spots.filter((s) => s.line.kind === kind).map((s) => s.size);
      if (big("yours").length > 0) for (const k of ["busy", "done", "stopped"]) for (const s of big(k)) expect(s).toBeLessThanOrEqual(Math.max(...big("yours")) + 1);
    }
  });

  test("a line keeps its size while it changes its mind", () => {
    const em = (x: string): number => x.length * 0.56;
    const sizes = (["working", "thinking", "talking", "code", "tool"] as const).map((doing) => arrange([who("a1", { name: "one", doing })], 101, null, new Set(), { wide: 1440, tall: 900, top: 50, bottom: 90, side: 108 }, em).spots[0]!.size);
    expect(new Set(sizes.map((s) => s.toFixed(1))).size).toBe(1);
  });

  test("someone on their own fills a narrow window too, whatever they're doing", () => {
    const em = (x: string): number => x.length * 0.56;
    const sizes = (["code", "tool"] as const).map((doing) => arrange([who("a1", { name: "one", doing })], 101, null, new Set(), { wide: 700, tall: 900, top: 70, bottom: 120, side: 52 }, em).spots[0]!);
    expect(sizes[0]!.rows).toEqual(["one is", "writing", "code"]);
    expect(sizes[0]!.size).toBeGreaterThan(55);
    expect(sizes[1]!.size).toBeCloseTo(sizes[0]!.size, 3);
  });

  test("whoever you're sitting next to is nearer than the others", () => {
    const em = (x: string): number => x.length * 0.56;
    const all = [who("a1", { name: "one" }), who("a2", { name: "two" }), who("a3", { name: "three" })];
    const [one, two] = lay(sentence(all, 101, "a2"), { wide: 1440, tall: 900, top: 50, bottom: 90, side: 108 }, em, "a2").spots;
    expect(two!.size).toBeGreaterThan(one!.size * 1.4);
  });

  test("breaks where you'd breathe, and otherwise in the middle", () => {
    const em = (x: string): number => x.length;
    expect(rowsOf("two is waiting for you", 2, em)).toEqual(["two is waiting", "for you"]);
    expect(rowsOf("two is waiting for you", 3, em)).toEqual(["two is", "waiting", "for you"]);
    expect(rowsOf("all 3 are done, 12 minutes ago", 2, em)).toEqual(["all 3 are done,", "12 minutes ago"]);
    expect(rowsOf("nobody", 3, em)).toEqual(["nobody"]);
  });

  test("the tab says who", () => {
    expect(headline(people(["a1", "code"]))).toBe("");
    expect(headline([who("a2", { name: "two", doing: "yours" })])).toBe("two is waiting for you");
    expect(headline(people(["a1", "yours"], ["a2", "yours"], ["a3", "done"]))).toBe("2 are waiting for you");
  });
});

describe("when it draws", () => {
  /** A screen that refreshes `hz` times a second, and a clock nobody's in a hurry with. */
  function screen(hz: number): Ticker & { until(t: number): void } {
    let t = 100;
    let n = 0;
    let due: { at: number; id: number; fn: () => void }[] = [];
    const add = (at: number, fn: () => void): number => (due.push({ at, id: ++n, fn }), n);
    return {
      now: () => t,
      frame: (fn) => add((Math.floor(t * hz + 1e-6) + 1) / hz, fn),
      later: (fn, ms) => add(t + ms / 1000, fn),
      drop: (a, b) => void (due = due.filter((d) => d.id !== a && d.id !== b)),
      until(to) {
        for (;;) {
          due.sort((a, b) => a.at - b.at || a.id - b.id);
          if (!due[0] || due[0].at > to) break;
          const next = due.shift()!;
          t = Math.max(t, next.at);
          next.fn();
        }
        t = to;
      },
    };
  }

  test.each([60, 120])("thirty a second for water, then slower, then not at all (%d Hz)", (hz) => {
    const s = screen(hz);
    const flows: number[] = [];
    const pace = new Pace((b) => (flows.push(b.flow / b.dt), false), s);
    pace.wake(5);
    s.until(105);
    expect(pace.drawn / 5).toBeGreaterThan(24);
    expect(pace.drawn / 5).toBeLessThanOrEqual(31);
    s.until(105 + SETTLE + 0.5);
    expect(flows[flows.length - 1]!).toBeLessThan(0.05);
    expect(pace.resting).toBe(true);
    const n = pace.drawn;
    s.until(4000);
    expect(pace.drawn).toBe(n);
    // A minute going by is one frame, and the water stays where it was.
    pace.once();
    expect(pace.drawn).toBe(n + 1);
    expect(flows[flows.length - 1]).toBe(0);
    s.until(4100);
    expect(pace.drawn).toBe(n + 1);
    pace.wake(1);
    s.until(4101);
    expect(pace.drawn).toBeGreaterThan(n + 20);
  });

  test("every frame while the words are moving, but not more than sixty, and none behind your back", () => {
    const s = screen(120);
    let moving = true;
    const pace = new Pace(() => moving, s);
    pace.wake(1);
    s.until(103);
    expect(pace.drawn / 3).toBeGreaterThan(50);
    expect(pace.drawn / 3).toBeLessThanOrEqual(61);
    pace.hide(true);
    const n = pace.drawn;
    pace.wake(9);
    pace.once();
    s.until(110);
    expect(pace.drawn).toBe(n);
    moving = false;
    pace.hide(false);
    pace.wake(1);
    s.until(111);
    expect(pace.drawn).toBeGreaterThan(n + 20);
  });
});

/** The page's own script, in a pretend window with a pretend band. */
describe("the page", () => {
  let js = "";
  let markup = "";
  beforeAll(async () => {
    js = await (await Bun.build({ entrypoints: ["src/listen/page.ts"], target: "browser", format: "iife" })).outputs[0]!.text();
    markup = (await Bun.file("src/listen/page.html").text()).replace(/<(script|link)[^>]*>(<\/script>)?/g, "");
  });

  async function open() {
    const w = new Window({ url: "http://localhost:4502/", width: 1200, height: 800 });
    w.document.write(markup);
    const pen: any = new Proxy({}, { get: (_, k) => (k === "measureText" ? (x: string) => ({ width: x.length * 56 }) : String(k).startsWith("create") ? () => ({ addColorStop() {} }) : k === "getExtension" ? () => null : () => {}), set: () => true, has: () => false });
    (w as any).HTMLCanvasElement.prototype.getContext = () => pen;
    const heard: any[] = [];
    let feed: any;
    let timers: (() => void)[] = [];
    class ES { onmessage: any; onerror: any; constructor() { feed = this; } }
    class Ctx { state = "running"; currentTime = 1; sampleRate = 48000; destination = {}; audioWorklet = { addModule: async () => {} }; resume = async () => {}; suspend = async () => {}; close = async () => {}; decodeAudioData = async () => ({ numberOfChannels: 1, getChannelData: () => new Float32Array(8) }); }
    class N { port = { onmessage: null, postMessage: (m: any) => { if (m.t === "hear") heard.push(m.event); } }; connect() {} disconnect() {} }
    const fonts = { load: async () => [] };
    Object.defineProperty(w.document, "fonts", { value: fonts, configurable: true });
    const scope: Record<string, unknown> = {
      window: w, document: w.document, HTMLElement: w.HTMLElement, localStorage: w.localStorage, matchMedia: () => ({ matches: false, addEventListener() {} }), innerWidth: 1200, innerHeight: 800, devicePixelRatio: 1,
      requestAnimationFrame: () => 1, cancelAnimationFrame() {}, addEventListener() {}, setInterval: () => 1, clearInterval() {}, setTimeout: (fn: () => void, ms: number) => (ms > 2000 ? timers.push(fn) : setTimeout(fn, ms)), clearTimeout: (n: number) => (typeof n === "number" ? (timers = []) : clearTimeout(n)),
      BroadcastChannel: class { postMessage() {} }, EventSource: ES, AudioContext: Ctx, AudioWorkletNode: N, fetch: async () => ({ json: async () => ({ zones: [] }), arrayBuffer: async () => new ArrayBuffer(8) }),
    };
    new Function(...Object.keys(scope), js)(...Object.values(scope));
    await Bun.sleep(5);
    const { document } = w;
    return {
      heard, feed, document,
      say: (m: Feed) => feed.onmessage({ data: JSON.stringify(m) }),
      wait: () => { const t = timers; timers = []; for (const fn of t) fn(); },
      lines: () => [...document.querySelectorAll("#agents li")].map((li) => li.textContent),
      $: (id: string) => document.getElementById(id) as unknown as HTMLElement,
      close: () => w.happyDOM.close(),
    };
  }
  const one = { id: "a1", name: "one", of: null, doing: "talking" } as const;
  const begin = (stream: string): Feed => ({ t: "event", id: "a1", event: { type: "begin", stream, at: 0, from: "claude", seed: 1 }, last: false });
  const piece = (stream: string): Stroke => ({ type: "stroke", stream, at: 0, chars: 30, words: 6, lines: 0, place: "prose", level: 0, ordinal: 0, opens: true, begins: true, stop: "sentence", past: 0, indent: 0, asking: false, sentence: 0, block: 0, sofar: 0, total: 0, grain: 0.3 });
  const says = (stream: string): Feed => ({ t: "event", id: "a1", event: piece(stream), last: false });

  test("the feed drops in the middle of a turn: the band is told it's over", async () => {
    const p = await open();
    p.say({ t: "hello", made: false, agents: [] });
    p.$("go").click();
    await Bun.sleep(30);
    p.say({ t: "agent", agent: one });
    p.say(begin("a1.1"));
    p.say(says("a1.1"));
    const ends = (): string[] => p.heard.filter((e) => e.type === "end").map((e) => `${e.stream} ${e.how}`);
    expect(p.heard.length).toBeGreaterThan(1);
    expect(ends()).toEqual([]);
    // The lid shuts. The turn ends while it's down.
    p.feed.onerror();
    expect(ends()).toEqual(["a1.1 lost"]);
    p.say({ t: "hello", made: false, agents: [{ ...one, doing: "done", quiet: 40, said: [piece("a1.1")] }] });
    expect(ends()).toEqual(["a1.1 lost"]);
    // And without anyone noticing it was gone: hello is enough.
    p.say({ t: "agent", agent: one });
    p.say(begin("a1.2"));
    p.say(says("a1.2"));
    p.say({ t: "hello", made: false, agents: [{ ...one, quiet: 1, said: [piece("a1.2")] }] });
    expect(ends()).toEqual(["a1.1 lost", "a1.2 lost"]);
    // Still talking after all that? It's picked up where it is.
    const n = p.heard.length;
    p.say(says("a1.2"));
    expect(p.heard.slice(n).map((e) => e.type)).toEqual(["begin", "stroke"]);
    await p.close();
  });

  test("says how everyone is before anybody has clicked anything, in real words", async () => {
    const p = await open();
    p.say({ t: "hello", made: false, agents: [] });
    expect(p.lines()).toEqual(["nobody yet. i'm listening."]);
    p.say({ t: "hello", made: false, agents: [{ ...one, doing: "tool", quiet: 12 * 60, said: [] }, { ...one, id: "a2", name: "two", doing: "yours", quiet: 60, said: [] }, { ...one, id: "a3", name: "three", doing: "done", quiet: 5000, said: [] }] });
    expect(p.lines()).toEqual(["two is waiting for you", "one is still running something", "three is done"]);
    expect(p.$("said").textContent).toBe("two is waiting for you");
    expect(p.document.title).toBe("two is waiting for you");
    expect(p.$("glass").getAttribute("aria-hidden")).toBe("true");
    const buttons = [...p.document.querySelectorAll("#agents button")];
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false", "false"]);
    (buttons[1] as unknown as HTMLElement).click();
    expect(p.document.querySelector("#agents [aria-pressed=true]")!.textContent).toBe("one is still running something");
    expect(p.$("hint").textContent).toContain("sitting next to one");
    await p.close();
  });

  test("the other half going away isn't somebody waiting for you", async () => {
    const p = await open();
    p.say({ t: "hello", made: false, agents: [{ ...one, doing: "yours", quiet: 1, said: [] }] });
    p.feed.onerror();
    // It asks again by itself. A blip isn't worth a word.
    expect(p.lines()).toEqual(["one is waiting for you"]);
    p.wait();
    expect(p.lines()).toEqual(["i can't hear them any more"]);
    expect(p.$("hint").textContent).toContain("bun run listen");
    expect(p.document.title).toBe("i can't hear them");
    p.say({ t: "hello", made: false, agents: [{ ...one, doing: "yours", quiet: 1, said: [] }] });
    expect(p.lines()).toEqual(["one is waiting for you"]);
    await p.close();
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
