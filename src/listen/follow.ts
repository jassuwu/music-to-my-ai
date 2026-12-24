import { spawnSync } from "node:child_process";
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { codexOwner, folderIn, madeAt, read, type Happening, type Tool } from "./transcripts";
import type { Status } from "./agents";

/**
 * Reads along while claude code and codex write. Opens files to read, never to
 * write, and keeps nothing it read: a line is parsed, handed on, and dropped.
 *
 * It says nothing about what goes wrong either. An error from JSON.parse quotes
 * the text it choked on, and an error from the disk quotes the path.
 *
 * There can be thousands of files, and all but a few are finished. So the ones
 * that are being written get looked at several times a second, the ones from
 * the last hour on every sweep, and the rest in turns.
 */
export interface Roots {
  /** ~/.claude, or wherever CLAUDE_CONFIG_DIR says. */
  readonly claude: string;
  /** ~/.codex, or CODEX_HOME. */
  readonly codex: string;
}

export interface Ears {
  land(key: string, tool: Tool, parent: string, happenings: readonly Happening[]): void;
  status(key: string, status: Status): void;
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
  /** Which file this is, whatever it's called. */
  file: number;
}

/** A resumed session starts with a copy of the old one. Lines this old aren't news. */
const OLD = 150_000;
/** Files that grew this lately are looked at on every poll. */
const HOT = 180_000;
/** This lately, or whose process is running: on every sweep. */
const WARM = 3600_000;
/** The rest take turns: each is looked at once in this many sweeps. At a sweep every 2.5 s, that's five seconds. */
export const TURNS = 2;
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

/** Is there such a process? One that's somebody else's says no, but it's there. */
export function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: unknown }).code === "EPERM";
  }
}

/**
 * When did it start, ms? Process numbers get used again, and a note that's older
 * than its process was somebody else's. Asked once a process, since it means
 * running `ps`. NaN: it wouldn't say, so give it the benefit of the doubt.
 */
export function started(pid: number): number {
  const { stdout } = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { env: { ...process.env, LC_ALL: "C", TZ: "UTC" }, encoding: "utf8", timeout: 2000 });
  return Date.parse(`${(stdout ?? "").trim()} UTC`);
}

/** A folder transcripts turn up in. It's only read again when something was added to it. */
interface Folder {
  readonly path: string;
  readonly tool: Tool;
  /** Folders inside it that still count. */
  readonly deep: number;
  /** Whose helpers these are. Nobody's: a place new sessions turn up. */
  readonly of: string | null;
  at: number;
}

export class Follow {
  private readonly known = new Map<string, Followed>();
  private readonly byKey = new Map<string, Followed>();
  private readonly folders = new Map<string, Folder>();
  /** Session files of running claude processes: when last read, and what it said. */
  private readonly running = new Map<string, { at: number; key: string; status: Status }>();
  /** Whether a note was written by the process that has its number now, and when it was. Asked once a process. */
  private readonly whose = new Map<string, { at: number; theirs: boolean }>();
  /** Folder names, for `where`. They go no further than this process. */
  private readonly places = new Map<string, string>();
  private first = true;
  private turn = 0;

  constructor(
    private readonly roots: Roots,
    private readonly ears: Ears,
    /** Wall clock, ms. */
    private readonly now: () => number = Date.now,
    private readonly alive: (pid: number) => boolean = running,
    private readonly born: (pid: number) => number = started,
  ) {
    this.folder(join(roots.claude, "projects"), "claude", 1, null);
    this.folder(join(roots.codex, "sessions"), "codex", 4, null);
  }

  /** The name of the folder someone is working in, if they said. */
  where(key: string): string {
    return this.places.get(key) ?? "";
  }

  /** Look for new files, and at the ones that had gone quiet. Every couple of seconds. */
  sweep(): void {
    this.turn = (this.turn + 1) % TURNS;
    const here = new Set([...this.running.values()].map((r) => r.key));
    const now = this.now();
    let n = 0;
    // What a visit finds is added to the end, and visited in the same go.
    for (const f of this.folders.values()) {
      const owner = f.of === null ? null : this.byKey.get(f.of);
      if (n++ % TURNS === this.turn || f.of === null || this.first || here.has(f.of) || (owner && now - owner.grew < WARM)) this.visit(f);
    }
    n = 0;
    for (const f of this.known.values()) if (n++ % TURNS === this.turn || now - f.grew < WARM || here.has(f.key) || here.has(f.parent)) this.catchUp(f);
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
      // One that crashed leaves its note behind, and the note says it's waiting for you.
      if (!this.alive(parseInt(name))) {
        this.whose.delete(name);
        continue;
      }
      try {
        const at = statSync(join(dir, name)).mtimeMs;
        const was = this.running.get(name);
        let whose = this.whose.get(name);
        // Nobody goes on writing in a dead one's note. So if it changes it's theirs, whatever the clock said.
        if (whose && whose.at !== at) whose = { at, theirs: true };
        whose ??= { at, theirs: !(this.born(parseInt(name)) > at + 2000) };
        this.whose.set(name, whose);
        if (!whose.theirs) continue;
        seen.add(name);
        if (was?.at === at) continue;
        const o = JSON.parse(readFileSync(join(dir, name), "utf8")) as { sessionId?: unknown; status?: unknown; waitingFor?: unknown };
        if (typeof o.sessionId !== "string") continue;
        // A dialog you opened yourself isn't a question.
        const waiting = o.status === "waiting" && o.waitingFor !== "dialog open";
        const status: Status = waiting ? "waiting" : o.status === "idle" ? "idle" : o.status === "busy" ? "busy" : "there";
        this.running.set(name, { at, key: o.sessionId, status });
        this.place(o.sessionId, o);
        // Somebody picked an old one up again. Its file is about to grow.
        const file = was?.key === o.sessionId ? undefined : this.byKey.get(o.sessionId);
        if (file) this.catchUp(file);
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

  private folder(path: string, tool: Tool, deep: number, of: string | null): void {
    if (!this.folders.has(path)) this.folders.set(path, { path, tool, deep, of, at: -1 });
  }

  /** Anything new in here? */
  private visit(f: Folder): void {
    let at: number;
    try {
      at = statSync(f.path).mtimeMs;
    } catch {
      return;
    }
    if (at === f.at) return;
    f.at = at;
    for (const name of files(f.path)) {
      const path = join(f.path, name);
      if (name.endsWith(".jsonl")) {
        if (!this.known.has(path)) this.meet(path, f.tool);
      } else if (name.includes(".")) continue;
      else if (f.deep > 0) this.folder(path, f.tool, f.deep - 1, f.of);
      // In a claude project, a folder with a session's name has its helpers in it.
      else if (f.tool === "claude" && f.of === null) this.folder(join(path, "subagents"), "claude", 3, name);
    }
  }

  private place(key: string, line: unknown): void {
    const folder = this.places.has(key) ? "" : folderIn(line);
    if (folder) this.places.set(key, folder);
  }

  private meet(path: string, tool: Tool): void {
    let size: number;
    let grew: number;
    let file: number;
    try {
      const s = statSync(path);
      size = s.size;
      grew = s.mtimeMs;
      file = s.ino;
    } catch {
      return;
    }
    const parts = path.split("/");
    const name = parts[parts.length - 1]!.slice(0, -6);
    const under = parts.indexOf("subagents");
    const f: Followed = { path, tool, key: name, parent: under > 0 ? parts[under - 1]! : "", at: size, grew, file };
    this.known.set(path, f);
    if (tool === "codex") this.introduce(f);
    if (!f.parent) this.byKey.set(f.key, f);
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
    const line = parse(head.subarray(0, end));
    const owner = codexOwner(line);
    if (!owner?.id) return;
    f.key = owner.id;
    f.parent = owner.parent;
    this.place(f.key, line);
  }

  private catchUp(f: Followed): void {
    let size: number;
    let file: number;
    try {
      ({ size, ino: file } = statSync(f.path));
    } catch {
      return;
    }
    // Shorter than it was. A new file under the old name is read from its top, a rewritten one from its end.
    if (size < f.at) f.at = file === f.file ? size : 0;
    f.file = file;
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
      if (!f.parent) this.place(f.key, line);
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
