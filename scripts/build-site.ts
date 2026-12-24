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
import { Glob } from "bun";
import { FRONT, recording } from "../lab/streams";
import { DIRECTIONS } from "../src/directions";
import { bundle, extension } from "./build";
import { copyPacks } from "./packs";
import { zip } from "./zip";

const OUT = "dist-site";
/** Long ones, like the ones you really get, to choose a sound by. */
const LONG = ["question", "essay", "code", "list", "thinking", "which"];

if (!process.argv.includes("--only-serve")) await build();

async function build(): Promise<void> {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  // What "download the zip" gives you is made from the same code as the page it's on.
  await extension(".out/extension");
  await Bun.write(`${OUT}/music-to-my-ai.zip`, await zip(".out/extension"));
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
    cp("site/agents.webp", `${OUT}/agents.webp`),
    copyPacks(DIRECTIONS, OUT),
    Bun.write(`${OUT}/replies.json`, JSON.stringify(await Promise.all([...new Glob("*.md").scanSync(FRONT)].sort().map((f) => recording(f.slice(0, -3), {}, FRONT))))),
    Bun.write(`${OUT}/long.json`, JSON.stringify(await Promise.all(LONG.map((id) => recording(id))))),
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
