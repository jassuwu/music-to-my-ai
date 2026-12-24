/**
 * Plays coding agents working in the terminal.
 *
 *   bun run listen            claude code and codex, as they write things down
 *   bun run listen --demo     made-up ones. nothing of yours is opened
 *   bun run listen --demo 6   six of them
 *   PORT=4600 bun run listen  somewhere else
 *
 * Then leave http://localhost:4502 open in a tab.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { CHOICES } from "../directions";
import { bundle } from "../../scripts/build";
import { packDir, packIds, readPack } from "../../scripts/packs";
import { Agents } from "./agents";
import { demo, demoFolder } from "./demo";
import { sse, type Feed } from "./feed";
import { Follow } from "./follow";

export const PORT = 4502;

/**
 * Only this page, on this Mac. The host check stops a website that points its
 * own name at 127.0.0.1; the other two stop one that just asks. Anyone may
 * follow a link to the page itself: it's empty until it has read the feed.
 */
export function allowed(req: Request, port: number): boolean {
  const host = req.headers.get("host");
  if (host !== `localhost:${port}` && host !== `127.0.0.1:${port}`) return false;
  const origin = req.headers.get("origin");
  if (origin !== null && origin.replace(/^http:\/\//, "") !== host) return false;
  const from = req.headers.get("sec-fetch-site");
  if (from === null || from === "same-origin" || from === "none") return true;
  return new URL(req.url).pathname === "/" && req.headers.get("sec-fetch-mode") === "navigate" && req.headers.get("sec-fetch-dest") === "document";
}

const GUARD = {
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "cross-origin-resource-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

export class Doors {
  private readonly open = new Set<ReadableStreamDefaultController<string>>();

  constructor(private readonly hello: () => Feed) {}

  tell(m: Feed): void {
    this.send(sse(m));
  }

  /** So nobody in between, or at either end, thinks it died. */
  beat(): void {
    this.send(":\n\n");
  }

  feed(): Response {
    let me: ReadableStreamDefaultController<string>;
    const body = new ReadableStream<string>({
      start: (c) => {
        me = c;
        this.open.add(c);
        // If I go away, look for me every second. Then who's here.
        c.enqueue(`retry: 1000\n${sse(this.hello())}`);
      },
      cancel: () => void this.open.delete(me),
    });
    return new Response(body, { headers: { ...GUARD, "content-type": "text/event-stream" } });
  }

  private send(text: string): void {
    for (const c of this.open) {
      try {
        // A tab that's asleep. It asks again when it wakes, and gets a fresh hello.
        if ((c.desiredSize ?? 0) < -2000) throw new Error("asleep");
        c.enqueue(text);
      } catch {
        this.open.delete(c);
        try {
          c.close();
        } catch {
          // Already was.
        }
      }
    }
  }
}

/**
 * `files` is every path there is, so there's nothing to climb out of. `where`
 * says which folder "a2" is working in. The feed never does: the page asks, for
 * one at a time, when you'd want to know.
 */
export function serve(port: number, doors: Doors, files: ReadonlyMap<string, string>, where: (id: string) => string = () => ""): ReturnType<typeof Bun.serve> {
  return Bun.serve({
    port,
    hostname: "127.0.0.1",
    development: false,
    idleTimeout: 60,
    error: () => new Response("something broke", { status: 500, headers: GUARD }),
    fetch: (req, server) => {
      if (!allowed(req, server.port ?? port)) return new Response("not from here", { status: 403, headers: GUARD });
      if (req.method !== "GET") return new Response("only to look at", { status: 405, headers: GUARD });
      const { pathname, search } = new URL(req.url);
      if (pathname === "/feed") return doors.feed();
      if (pathname === "/where") return new Response(where(search.slice(1)), { headers: { ...GUARD, "content-type": "text/plain; charset=utf-8" } });
      const file = files.get(pathname);
      return file ? new Response(Bun.file(file), { headers: GUARD }) : new Response("nothing here", { status: 404, headers: GUARD });
    },
  });
}

export async function build(): Promise<Map<string, string>> {
  const out = ".out/listen";
  await bundle(["src/listen/page.ts", "src/stage/worklet.ts"], out);
  const files = new Map([
    ["/", "src/listen/page.html"],
    ["/page.css", "src/listen/page.css"],
    ["/page.js", `${out}/page.js`],
    ["/worklet.js", `${out}/worklet.js`],
    ["/icon.png", "assets/icons/icon-32.png"],
    ["/rounded.woff2", "site/fonts/rounded.woff2"],
    ["/rounded-heavy.woff2", "site/fonts/rounded-heavy.woff2"],
  ]);
  for (const id of packIds(CHOICES)) {
    const pack = await readPack(id);
    files.set(`/packs/${id}/pack.json`, join(packDir(id), "pack.json"));
    for (const z of pack.zones) files.set(`/packs/${id}/${z.file}`, join(packDir(id), pack.from ?? ".", z.file));
  }
  return files;
}

const SRC = join(import.meta.dir, "..");
/**
 * Which line of mine broke. An error can quote a transcript, and a transcript
 * can be full of file names and other people's stacks, so what it says is cut
 * off first and only calls that go through my own files count.
 */
export function spot(error: unknown): string {
  if (!(error instanceof Error) || typeof error.stack !== "string") return "somewhere";
  const { stack, message } = error;
  const said = message ? stack.indexOf(message) : 0;
  // The message isn't in it the way it's written: there's no telling the two apart.
  if (said < 0) return "somewhere";
  for (const line of stack.slice(said + message.length).split("\n")) {
    const frame = /^\s*at (?:.*\()?(\/[^()]*\.ts):(\d+)(?::\d+)?\)?$/.exec(line);
    if (frame && frame[1]!.startsWith(`${SRC}/`)) return `${frame[1]!.slice(SRC.length + 1)}:${frame[2]}`;
  }
  return "somewhere";
}

function hushed(error: unknown): void {
  const kind = error instanceof Error && /^[A-Z][A-Za-z]{0,24}Error$/.test(error.name) ? ` (${error.name})` : "";
  console.error(`something went wrong at ${spot(error)}${kind}. i'm not saying more, it might quote you.`);
}

if (import.meta.main) {
  process.on("uncaughtException", hushed);
  process.on("unhandledRejection", hushed);
  const args = process.argv.slice(2);
  const port = Number(process.env.PORT) || PORT;
  const made = args.includes("--demo");
  const files = await build();
  const clock = { now: () => performance.now() / 1000, later: (s: number, fn: () => void) => void setTimeout(fn, s * 1000) };
  const agents = new Agents((m) => doors.tell(m), clock, Math.random, made);
  const doors = new Doors(() => agents.hello());
  let folder = (key: string): string => (key ? demoFolder(key) : "");
  try {
    serve(port, doors, files, (id) => folder(agents.keyOf(id)));
  } catch {
    console.error(`something is already on port ${port}. probably me, in another window.`);
    process.exit(1);
  }
  console.log(`http://localhost:${port}  ${made ? "made-up agents. nothing of yours is open." : "reading along. leave it open in a tab."}`);
  if (made) {
    agents.onMet = (name, key) => console.log(`${name} is in ${demoFolder(key)}, which isn't real either`);
    demo(agents, clock, Number(args[args.indexOf("--demo") + 1]) || 3);
  } else {
    const follow = new Follow({ claude: process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), codex: process.env.CODEX_HOME ?? join(homedir(), ".codex") }, agents);
    folder = (key) => follow.where(key);
    // So you can tell which one two is.
    agents.onMet = (name, key, tool) => console.log(`${name} is in ${follow.where(key) || "a folder it didn't mention"} (${tool === "codex" ? "codex" : "claude code"})`);
    follow.sweep();
    follow.ask();
    setInterval(() => follow.poll(), 120);
    setInterval(() => follow.sweep(), 2500);
    setInterval(() => follow.ask(), 700);
  }
  setInterval(() => agents.sweep(), 60_000);
  setInterval(() => doors.beat(), 15_000);
}
