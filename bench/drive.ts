/**
 * A headless Chrome, driven down its own debug port with what bun already has.
 * Used by the scripts in here to measure and to take stills. A throwaway
 * profile, muted, gone when the script is.
 *
 *   CHROME=/path/to/chrome-headless-shell bun bench/<script>.ts
 */
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

function find(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (f === "chrome-headless-shell" && statSync(p).isFile()) return p;
    if (statSync(p).isDirectory()) {
      const inner = find(p);
      if (inner) return inner;
    }
  }
  return undefined;
}

export interface Tab {
  evaluate<T>(js: string): Promise<T>;
  send(method: string, params?: object): Promise<any>;
  shot(file: string, clip?: { x: number; y: number; width: number; height: number }): Promise<void>;
  close(): Promise<void>;
}
export interface Browser {
  /** With `answer`, every request is answered here and nothing needs a port. */
  open(url: string, size?: [number, number], answer?: (url: string) => Promise<Response>): Promise<Tab>;
  version: string;
  close(): Promise<void>;
}

/** Longer than this and something is wrong. Nobody wants a stray browser. */
const LIMIT = 150_000;

export async function browser(flags: string[] = []): Promise<Browser> {
  const exe = process.env.CHROME ?? find(join(homedir(), ".t3/tools"));
  if (!exe) throw new Error("say where a chrome is: CHROME=...");
  const profile = await mkdtemp(join(tmpdir(), "mtma-"));
  const proc = Bun.spawn([exe, "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--use-angle=metal", "--mute-audio", "--no-first-run", ...flags, "about:blank"], { stderr: "pipe", stdout: "ignore" });
  // However this script ends, the browser ends with it.
  const bury = (): void => {
    proc.kill(9);
    rmSync(profile, { recursive: true, force: true });
  };
  process.on("exit", bury);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(1));
  setTimeout(() => (console.error("took too long"), process.exit(1)), LIMIT).unref();
  let ws: WebSocket;
  let said = "";
  for await (const chunk of proc.stderr) {
    said += new TextDecoder().decode(chunk);
    const m = /ws:\/\/\S+/.exec(said);
    if (m) {
      ws = new WebSocket(m[0]);
      break;
    }
  }
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
  let id = 0;
  const waiting = new Map<number, { ok: (x: any) => void; no: (e: Error) => void; what: string }>();
  const listeners = new Set<(m: any) => void>();
  ws!.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    if (m.method) for (const l of listeners) l(m);
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.no(new Error(`${w.what}: ${m.error.message}`));
    else w.ok(m.result);
  };
  const send = (method: string, params: object = {}, sessionId?: string): Promise<any> =>
    new Promise((ok, no) => {
      waiting.set(++id, { ok, no, what: method });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return {
    version: (await send("Browser.getVersion")).product,
    async open(url, [width, height] = [1200, 800], answer) {
      const { targetId } = await send("Target.createTarget", { url: "about:blank", width, height });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      const on = (method: string, params?: object): Promise<any> => send(method, params, sessionId);
      await on("Page.enable");
      if (answer) {
        listeners.add((m) => {
          if (m.method !== "Fetch.requestPaused" || m.sessionId !== sessionId) return;
          const { requestId, request } = m.params;
          void answer(request.url)
            .then(async (r) => on("Fetch.fulfillRequest", {
              requestId, responseCode: r.status, responseHeaders: [...r.headers].map(([name, value]) => ({ name, value })), body: Buffer.from(await r.arrayBuffer()).toString("base64"),
            }))
            .catch(() => {});
        });
        await on("Fetch.enable");
      }
      await on("Page.navigate", { url });
      const evaluate = async <T>(expression: string): Promise<T> => {
        const r = await on("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value as T;
      };
      for (let i = 0; i < 200 && (await evaluate("document.readyState + location.href.startsWith('about')")) !== "completefalse"; i++) await Bun.sleep(50);
      return {
        evaluate,
        send: on,
        async shot(file, clip) {
          const { data } = await on("Page.captureScreenshot", { format: "png", ...(clip ? { clip: { ...clip, scale: 2 } } : {}) });
          await Bun.write(file, Buffer.from(data, "base64"));
        },
        close: () => send("Target.closeTarget", { targetId }),
      };
    },
    async close() {
      ws.close();
      proc.kill();
      await proc.exited;
      process.off("exit", bury);
      await rm(profile, { recursive: true, force: true });
    },
  };
}
