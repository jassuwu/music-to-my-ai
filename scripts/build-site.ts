/**
 * The site, into dist-site/. It imports the extension's own code straight out of
 * src/, so what a visitor hears is what they'd install.
 *
 *   bun run site            build
 *   bun run site --serve    build, then http://localhost:4500
 *   bun run site --only-serve
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { recording } from "../lab/streams";
import { DIRECTIONS } from "../src/directions";
import { bundle } from "./build";
import { copyPacks } from "./packs";

const OUT = "dist-site";
const SAY = ["hello", "question", "code", "list", "essay", "thinking", "which", "table", "poem", "error", "done", "agent", "long", "clip", "promo"];

if (!process.argv.includes("--only-serve")) await build();

async function build(): Promise<void> {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await bundle(["site/main.ts", "site/choose.ts", "site/stand.ts", "src/popup/popup.ts", "src/stage/worklet.ts"], OUT, true);
  await Promise.all([
    cp("site/index.html", `${OUT}/index.html`),
    cp("site/choose.html", `${OUT}/choose.html`),
    cp("site/privacy.html", `${OUT}/privacy.html`),
    // The extension's own popup, with something to stand in for Chrome.
    Bun.file("src/popup/popup.html").text().then((html) => Bun.write(`${OUT}/popup.html`, html.replace('<script src="popup.js">', '<script src="stand.js"></script>$&'))),
    cp("src/popup/popup.css", `${OUT}/popup.css`),
    cp("site/style.css", `${OUT}/style.css`),
    cp("site/fonts", `${OUT}/fonts`, { recursive: true }),
    cp("assets/icons", `${OUT}/icons`, { recursive: true }),
    cp("assets/promo.png", `${OUT}/promo.png`),
    copyPacks(DIRECTIONS, OUT),
    Bun.write(`${OUT}/replies.json`, JSON.stringify(await Promise.all(SAY.map((id) => recording(id))))),
  ]);
  console.log(`built ${OUT}/`);
}

if (process.argv.some((a) => a === "--serve" || a === "--only-serve")) {
  const server = Bun.serve({
    port: Number(process.env.PORT ?? 4500),
    async fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname);
      if (path.includes("..")) return new Response("no", { status: 400 });
      for (const p of [path, `${path}.html`, `${path}index.html`]) {
        const f = Bun.file(join(OUT, p));
        if (await f.exists()) return new Response(f, { headers: { "cache-control": "no-cache" } });
      }
      return new Response("nothing here", { status: 404 });
    },
  });
  console.log(`on http://localhost:${server.port}  (and /choose, to pick a sound)`);
}
