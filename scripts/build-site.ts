/**
 * The site, into dist-site/. One page and its script, which imports the
 * extension's own code straight out of src/, so what a visitor hears is what
 * they'd install.
 *
 *   bun run site                build
 *   bun run site --serve        build, then http://localhost:4500
 *   bun run site --only-serve
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { CHOICES } from "../src/directions";
import { bundle } from "./build";
import { copyPacks } from "./packs";

const OUT = "dist-site";

if (!process.argv.includes("--only-serve")) {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await bundle(["site/demo.ts", "src/stage/worklet.ts"], OUT, true);
  // The room is most of the weight, so it comes by itself, after the page.
  await bundle(["site/room/room.ts"], OUT, true, "esm");
  // Making it small drops the licence, and the licence says not to.
  await Bun.write(`${OUT}/room.js`, `/*!\nthree.js\n${await Bun.file("node_modules/three/LICENSE").text()}*/\n${await Bun.file(`${OUT}/room.js`).text()}`);
  await cp("site/index.html", `${OUT}/index.html`);
  await cp("assets/icons", `${OUT}/icons`, { recursive: true });
  await cp("assets/promo.png", `${OUT}/promo.png`);
  await copyPacks(CHOICES, OUT);
  console.log(`built ${OUT}/`);
}

if (process.argv.some((a) => a === "--serve" || a === "--only-serve")) {
  const server = Bun.serve({
    port: Number(process.env.PORT ?? 4500),
    async fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname);
      if (path.includes("..")) return new Response("no", { status: 400 });
      const file = Bun.file(join(OUT, path === "/" ? "index.html" : path));
      if (!(await file.exists())) return new Response("nothing here", { status: 404 });
      return new Response(file, { headers: { "cache-control": path.startsWith("/packs/") ? "max-age=600" : "no-cache" } });
    },
  });
  console.log(`on http://localhost:${server.port}`);
}
