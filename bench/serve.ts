/**
 * The bench: the built extension on pretend chat pages, in one tab.
 *
 *   bun run bench     http://localhost:4501
 */
import { Glob } from "bun";
import { recording } from "../lab/streams";
import { bundle, manifest } from "../scripts/build";
import { $ } from "bun";

const HTML = "text/html; charset=utf-8";

/** Builds, and answers for every page of the bench. Our own pages get the manifest's policy, so that's tested too. */
export async function answers(build = true): Promise<(url: string) => Promise<Response>> {
  if (build) await $`bun run scripts/build.ts`.quiet();
  await bundle(["bench/index.ts", "bench/chat.ts", "bench/boot.ts"], ".out/bench");
  const policy = (await manifest()).content_security_policy as { extension_pages: string };
  const replies = [...new Glob("*.md").scanSync("lab/replies")].map((f) => f.replace(".md", "")).sort();
  const boot = '<script src="/bench/boot.js"></script>';
  const page = (body: string, ours = false): Response =>
    new Response(body, { headers: { "content-type": HTML, "cache-control": "no-store", ...(ours ? { "content-security-policy": policy.extension_pages } : {}) } });

  return async (url) => {
    const path = new URL(url).pathname;
    if (path === "/") return page(await Bun.file("bench/index.html").text());
    if (path === "/recordings") return Response.json(replies);
    if (path.startsWith("/recording/")) {
      const id = path.slice(11);
      return replies.includes(id) ? Response.json(await recording(id)) : new Response("no such reply", { status: 404 });
    }
    if (path === "/bench/background.html") return page(`<!doctype html>${boot}<script src="/ext/background.js"></script>`, true);
    if (path === "/bench/chat.html") return page((await Bun.file("bench/chat.html").text()).replace("<main", `${boot}<main`));
    if (path === "/ext/player.html" || path === "/ext/popup.html") {
      return page((await Bun.file(`dist${path.slice(4)}`).text()).replace("<title>", `${boot}<title>`), true);
    }
    const file = path.startsWith("/ext/") ? `dist/${path.slice(5)}` : path.startsWith("/bench/") ? `.out/bench/${path.slice(7)}` : "";
    if (!file || file.includes("..")) return new Response("no", { status: 404 });
    const f = Bun.file(file);
    return (await f.exists()) ? new Response(f, { headers: { "cache-control": "no-store" } }) : new Response("no", { status: 404 });
  };
}

if (import.meta.main) {
  const answer = await answers();
  const server = Bun.serve({ port: Number(process.env.PORT ?? 4501), hostname: "127.0.0.1", fetch: (req) => answer(req.url) });
  console.log(`bench on ${server.url}`);
}
