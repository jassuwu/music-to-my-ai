import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { Message, ToPopup } from "../src/extension/wire";
import { SETTINGS } from "../src/extension/wire";
import type { Far } from "../site/stand";

/** The popup as it's shipped, on what the site gives it for a Chrome. Whatever it reaches for has to be there. */
test("the extension's own popup runs on the page", async () => {
  const built = await Bun.build({ entrypoints: ["site/stand.ts", "src/popup/popup.ts"], target: "browser", format: "iife", naming: "[name].js" });
  const code = Object.fromEntries(await Promise.all(built.outputs.map(async (o) => [o.path.replace(/^.*\//, ""), await o.text()])));
  const w = new Window() as any;
  const errors: unknown[] = [];
  const failed = (e: unknown): void => void errors.push(e);
  process.on("unhandledRejection", failed);
  try {
    w.document.write((await Bun.file("src/popup/popup.html").text()).replace(/<(script|link)[^>]*>(<\/script>)?/g, ""));
    const pen: any = new Proxy({}, { get: (_, k) => (String(k).startsWith("create") ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
    w.HTMLCanvasElement.prototype.getContext = () => pen;
    w.requestAnimationFrame = () => 1;
    const scope: Record<string, unknown> = {
      window: w, document: w.document, navigator: { platform: "MacIntel" }, matchMedia: () => ({ matches: false, addEventListener() {} }), devicePixelRatio: 2,
      IntersectionObserver: class { observe() {} }, requestAnimationFrame: () => 1,
    };
    const run = (js: string): void => void new Function(...Object.keys(scope), js)(...Object.values(scope));
    run(code["stand.js"]!);
    scope.chrome = w.chrome;
    run(code["popup.js"]!);
    const asked: Message[] = [];
    let tell!: (m: ToPopup) => void;
    w.plug({ here: "this page", settings: SETTINGS, kept: { from: "claude", events: [{ type: "begin", stream: "a", at: 0, from: "claude", seed: 1 }] }, change() {}, ask: (m) => (asked.push(m), true), watch() {}, open: (fn) => (tell = fn) } satisfies Far);
    await Bun.sleep(30);
    expect(errors).toEqual([]);
    expect(w.document.getElementById("state").textContent).toBe("waiting for this page to say something.");
    tell({ t: "now", playing: [{ from: "this page", place: "code" }], quiet: false, seen: false, again: false, trouble: "" });
    expect(w.document.getElementById("state").textContent).toBe("this page is writing code.");
    tell({ t: "now", playing: [], quiet: false, seen: false, again: false, trouble: "" });
    // The last thing it sets up.
    w.document.getElementById("again").click();
    await Bun.sleep(10);
    expect(asked.at(-1)).toMatchObject({ to: "player", t: "again" });
  } finally {
    process.off("unhandledRejection", failed);
    await w.happyDOM.close();
  }
});
