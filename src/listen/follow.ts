import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { codexOwner, madeAt, read, type Happening, type Tool } from "./transcripts";
import type { Status } from "./agents";

/**
 * Reads along while claude code and codex write. Opens files to read, never to
 * write, and keeps nothing it read: a line is parsed, handed on, and dropped.
 *
 * It says nothing about what goes wrong either. An error from JSON.parse quotes
 * the text it choked on, and an error from the disk quotes the path.
 */
export interface Roots {
  /** ~/.claude, or wherever CLAUDE_CONFIG_DIR says. */
  readonly claude: string;
  /** ~/.codex, or CODEX_HOME. */
  readonly codex: string;
}

export interface Ears {
  land(key: string, tool: Tool, parent: string, happenings: readonly Happening[]): void;
  status(key: string, status: Status, alive?: boolean): void;
  lost(key: string): void;
}

interface Followed {
  readonly path: string;
  readonly tool: Tool;
  key: string;
  parent: string;
  at: number;
  /** Last time it grew, wall clock, ms. */
  grew: number;
}

/** A resumed session starts with a copy of the old one. Lines this old aren't news. */
const OLD = 150_000;
/** Files that grew this lately are looked at on every poll, the rest on every sweep. */
const HOT = 180_000;
/** The most to take in at once. A line bigger than this is a picture. */
const GULP = 8 << 20;
const NEWLINE = 10;

const files = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

export class Follow {
  private readonly known = new Map<string, Followed>();
  /** Session files of running claude processes: when last read, and what it said. */
  private readonly running = new Map<string, { at: number; key: string; status: Status }>();
  private first = true;

  constructor(
    private readonly roots: Roots,
    private readonly ears: Ears,
    /** Wall clock, ms. */
    private readonly now: () => number = Date.now,
  ) {}

  /** Look for new files, and at the ones that had gone quiet. Every couple of seconds. */
  sweep(): void {
    for (const [path, tool] of this.transcripts()) {
      const f = this.known.get(path);
      if (f) this.catchUp(f);
      else this.meet(path, tool);
    }
    this.first = false;
  }

  /** The ones that are being written right now. Several times a second. */
  poll(): void {
    const now = this.now();
    for (const f of this.known.values()) if (now - f.grew < HOT) this.catchUp(f);
  }

  /**
   * Claude code keeps a note per running process: busy, waiting or idle. It's
   * the only place that says "needs a yes", which never gets into a transcript.
   */
  ask(): void {
    const dir = join(this.roots.claude, "sessions");
    const seen = new Set<string>();
    for (const name of files(dir)) {
      // There are keys in this folder as well. Not those.
      if (!/^\d+\.json$/.test(name)) continue;
      seen.add(name);
      try {
        const at = statSync(join(dir, name)).mtimeMs;
        const was = this.running.get(name);
        if (was?.at === at) continue;
        const o = JSON.parse(readFileSync(join(dir, name), "utf8")) as { sessionId?: unknown; status?: unknown; waitingFor?: unknown };
        if (typeof o.sessionId !== "string") continue;
        // A dialog you opened yourself isn't a question.
        const waiting = o.status === "waiting" && o.waitingFor !== "dialog open";
        const status: Status = waiting ? "waiting" : o.status === "idle" ? "idle" : "busy";
        this.running.set(name, { at, key: o.sessionId, status });
        if (!was || was.status !== status || was.key !== o.sessionId) this.ears.status(o.sessionId, status);
      } catch {
        // Half written. It'll be whole next time.
      }
    }
    for (const [name, { key }] of this.running) {
      if (seen.has(name)) continue;
      this.running.delete(name);
      this.ears.lost(key);
    }
  }

  private *transcripts(): Generator<[string, Tool]> {
    const claude = join(this.roots.claude, "projects");
    for (const project of files(claude)) {
      const dir = join(claude, project);
      for (const name of files(dir)) {
        if (name.endsWith(".jsonl")) yield [join(dir, name), "claude"];
        else if (!name.includes(".")) for (const path of below(join(dir, name, "subagents"), 3)) yield [path, "claude"];
      }
    }
    for (const path of below(join(this.roots.codex, "sessions"), 4)) yield [path, "codex"];
  }

  private meet(path: string, tool: Tool): void {
    let size: number;
    let grew: number;
    try {
      const s = statSync(path);
      size = s.size;
      grew = s.mtimeMs;
    } catch {
      return;
    }
    const parts = path.split("/");
    const name = parts[parts.length - 1]!.slice(0, -6);
    const under = parts.indexOf("subagents");
    const f: Followed = { path, tool, key: name, parent: under > 0 ? parts[under - 1]! : "", at: size, grew };
    this.known.set(path, f);
    if (tool === "codex") this.introduce(f);
    // What was there before I was is history. A file that's new since is read from the top.
    if (this.first) return;
    f.at = Math.max(0, size - GULP);
    this.catchUp(f);
  }

  /** The first line of a codex file says whose it is. It's long: there are instructions in it. */
  private introduce(f: Followed): void {
    const head = this.bytes(f.path, 0, 1 << 20);
    const end = head?.indexOf(NEWLINE) ?? -1;
    if (!head || end < 0) return;
    const owner = codexOwner(parse(head.subarray(0, end)));
    if (!owner?.id) return;
    f.key = owner.id;
    f.parent = owner.parent;
  }

  private catchUp(f: Followed): void {
    let size: number;
    try {
      size = statSync(f.path).size;
    } catch {
      return;
    }
    if (size < f.at) f.at = size; // Rewritten. Carry on from its end.
    if (size === f.at) return;
    const got = this.bytes(f.path, f.at, Math.min(GULP, size - f.at));
    if (!got) return;
    const whole = got.lastIndexOf(NEWLINE) + 1;
    if (whole === 0) {
      // Half a line waits for its other half. One that never ends is skipped.
      if (got.length === GULP) f.at += GULP;
      return;
    }
    f.at += whole;
    f.grew = this.now();
    const out: Happening[] = [];
    for (let from = 0; from < whole; ) {
      const to = got.indexOf(NEWLINE, from);
      const line = parse(got.subarray(from, to));
      from = to + 1;
      const made = madeAt(line);
      if (!Number.isFinite(made) || f.grew - made > OLD) continue;
      out.push(...read(f.tool, line));
    }
    this.ears.land(f.key, f.tool, f.parent, out);
  }

  private bytes(path: string, from: number, length: number): Buffer | null {
    let fd = -1;
    try {
      fd = openSync(path, "r");
      const n = Math.min(length, fstatSync(fd).size - from);
      if (n <= 0) return null;
      const b = Buffer.allocUnsafe(n);
      return b.subarray(0, readSync(fd, b, 0, n, from));
    } catch {
      return null;
    } finally {
      if (fd >= 0) closeSync(fd);
    }
  }
}

function parse(line: Uint8Array): unknown {
  if (line.length === 0) return null;
  try {
    return JSON.parse(Buffer.from(line.buffer, line.byteOffset, line.byteLength).toString("utf8"));
  } catch {
    return null;
  }
}

function* below(dir: string, deep: number): Generator<string> {
  for (const name of files(dir)) {
    if (name.endsWith(".jsonl")) yield join(dir, name);
    else if (deep > 0 && !name.includes(".")) yield* below(join(dir, name), deep - 1);
  }
}
