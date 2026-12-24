/**
 * The bench: the built extension on pretend chat pages, in one tab.
 *
 *   bun run bench     http://localhost:4501
 */
import { Glob } from "bun";
import { recording } from "../lab/streams";
import { bundle } from "../scripts/build";
import { $ } from "bun";

await $`bun run scripts/build.ts`.quiet();
await bundle(["bench/index.ts", "bench/chat.ts"], ".out/bench");
const replies = [...new Glob("*.md").scanSync("lab/replies")].map((f) => f.replace(".md", "")).sort();
const boot = "<script>window.chrome = parent.chromeFor(window)</script>";

const server = Bun.serve({
  port: Number(process.env.PORT ?? 4501),
  hostname: "127.0.0.1",
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/") return new Response(Bun.file("bench/index.html"));
    if (path === "/recordings") return Response.json(replies);
    if (path.startsWith("/recording/")) {
      const id = path.slice(11);
      return replies.includes(id) ? Response.json(await recording(id)) : new Response("no such reply", { status: 404 });
    }
    if (path === "/bench/background.html") return page(`<!doctype html>${boot}<script src="/ext/background.js"></script>`);
    if (path === "/bench/chat.html") return page((await Bun.file("bench/chat.html").text()).replace("<main", `${boot}<main`));
    if (path === "/ext/player.html" || path === "/ext/popup.html") {
      return page((await Bun.file(`dist${path.slice(4)}`).text()).replace("<title>", `${boot}<title>`));
    }
    const file = path.startsWith("/ext/") ? `dist/${path.slice(5)}` : path.startsWith("/bench/") ? `.out/bench/${path.slice(7)}` : "";
    if (!file || file.includes("..")) return new Response("no", { status: 404 });
    const f = Bun.file(file);
    return (await f.exists()) ? new Response(f, { headers: { "cache-control": "no-store" } }) : new Response("no", { status: 404 });
  },
});
const page = (body: string): Response => new Response(body, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
console.log(`bench on ${server.url}`);
