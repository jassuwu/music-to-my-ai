/**
 * One line of a transcript in, what happened out. Two tools, two formats, both
 * worked out from the names of their keys. Anything unknown is nothing: these
 * files change with every release and a new kind of line shouldn't be a noise.
 *
 * Has the words. Only the reader gets them after this (see landing.ts).
 */
export type Tool = "claude" | "codex";

export type Happening =
  | { readonly what: "thought" | "said" | "wrote" | "ran" | "asked"; readonly text: string }
  /** You said something, or a tool came back: it's working again. */
  | { readonly what: "busy" }
  | { readonly what: "finished" }
  | { readonly what: "stopped" };

type Bag = Record<string, unknown>;
const bag = (x: unknown): Bag => (typeof x === "object" && x !== null ? (x as Bag) : {});
const list = (x: unknown): Bag[] => (Array.isArray(x) ? x.map(bag) : []);
const str = (x: unknown): string => (typeof x === "string" ? x : "");

/** When the tool says the line was made, in ms. NaN when it doesn't. */
export const madeAt = (line: unknown): number => Date.parse(str(bag(line).timestamp));

/** The name of the folder it was working in, for the window this runs in. Nothing in it can move the cursor about. */
export const folderIn = (line: unknown): string => {
  const o = bag(line);
  const path = str(o.cwd) || str(bag(o.payload).cwd);
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop()!.replace(/\p{C}/gu, "").slice(0, 60);
};

/** All the text in a tool call, whatever the tool. */
const textIn = (x: unknown): string => {
  if (typeof x === "string") return x;
  if (typeof x !== "object" || x === null) return "";
  return Object.values(x).map(textIn).filter(Boolean).join(" ");
};

export const read = (tool: Tool, line: unknown): Happening[] => (tool === "claude" ? claude(bag(line)) : codex(bag(line)));

// ------------------------------------------------------------- claude code

/** Every line of a message carries how the whole message stopped. */
const LAST = new Set(["end_turn", "stop_sequence", "max_tokens", "refusal"]);

function claude(o: Bag): Happening[] {
  const message = bag(o.message);
  if (o.type === "user") {
    if (o.isMeta === true || o.isCompactSummary === true) return [];
    return [{ what: "busy" }];
  }
  if (o.type !== "assistant") return [];
  // Written by the tool about itself: out of credit, no network.
  if (o.isApiErrorMessage === true) return [{ what: "stopped" }];
  const out: Happening[] = [];
  for (const b of list(message.content)) {
    if (b.type === "thinking") out.push({ what: "thought", text: str(b.thinking) });
    else if (b.type === "text") out.push({ what: "said", text: str(b.text) });
    else if (b.type === "tool_use") out.push(claudeTool(str(b.name), bag(b.input)));
  }
  // A thought on its own never ends a turn. What it says next is right behind.
  if (LAST.has(str(message.stop_reason)) && out[out.length - 1]?.what !== "thought") out.push({ what: "finished" });
  return out;
}

function claudeTool(name: string, input: Bag): Happening {
  if (name === "Edit" || name === "Write" || name === "MultiEdit" || name === "NotebookEdit") {
    const parts = [str(input.new_string), str(input.content), str(input.new_source), ...list(input.edits).map((e) => str(e.new_string))];
    return { what: "wrote", text: parts.filter(Boolean).join("\n") };
  }
  if (name === "AskUserQuestion") return { what: "asked", text: list(input.questions).map((q) => str(q.question)).join("\n\n") };
  if (name === "ExitPlanMode") return { what: "asked", text: str(input.plan) };
  return { what: "ran", text: textIn(input) };
}

// ------------------------------------------------------------------- codex

/** What it says is in the file twice, as an item and as an event. Items only. */
function codex(o: Bag): Happening[] {
  const p = bag(o.payload);
  if (o.type === "event_msg") {
    if (p.type === "task_started" || p.type === "turn_started") return [{ what: "busy" }];
    if (p.type === "task_complete" || p.type === "turn_complete") return [{ what: "finished" }];
    if (p.type === "turn_aborted") return [{ what: "stopped" }];
    return [];
  }
  if (o.type !== "response_item") return [];
  switch (p.type) {
    case "message":
      return p.role === "assistant" ? [{ what: "said", text: list(p.content).map((c) => str(c.text)).join("") }] : [];
    case "reasoning":
      return [{ what: "thought", text: list(p.summary).map((s) => str(s.text)).join("\n\n") }];
    case "function_call":
      return [codexTool(str(p.name), str(p.arguments))];
    case "custom_tool_call":
      return [codexTool(str(p.name), str(p.input))];
    case "local_shell_call":
    case "web_search_call":
    case "tool_search_call":
      return [{ what: "ran", text: textIn(p.action ?? p.arguments) }];
    case "function_call_output":
    case "custom_tool_call_output":
      return [{ what: "busy" }];
    default:
      return [];
  }
}

function codexTool(name: string, input: string): Happening {
  if (input.includes("*** Begin Patch")) return { what: "wrote", text: added(input) };
  if (name !== "request_user_input") return { what: "ran", text: input };
  let questions: Bag[] = [];
  try {
    questions = list(bag(JSON.parse(input)).questions);
  } catch {
    // Still a question, even if it can't be read.
  }
  return { what: "asked", text: questions.map((q) => str(q.question)).join("\n\n") };
}

/** The lines a patch adds. Sometimes the whole patch is one string inside a script. */
function added(patch: string): string {
  const lines = (patch.includes("\n+") ? patch : patch.replaceAll("\\n", "\n")).split("\n");
  return lines.filter((l) => l.startsWith("+")).map((l) => l.slice(1)).join("\n");
}

/** Who a codex file belongs to. Its first line says, and says if it's a helper. */
export function codexOwner(line: unknown): { id: string; parent: string } | null {
  const o = bag(line);
  if (o.type !== "session_meta") return null;
  const p = bag(o.payload);
  const spawn = bag(bag(bag(p.source).subagent).thread_spawn);
  return { id: str(p.id), parent: str(spawn.parent_thread_id) || str(p.parent_thread_id) };
}
