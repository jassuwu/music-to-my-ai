/**
 * bun run site && bun lab/brand/serve.ts: all four on http://localhost:4502, and each one in the room.
 */
import { BRANDS, word } from "./make";
const page = await Bun.file("site/index.html").text();
const room = (id: string): string => { const b = BRANDS.find((x) => x.id === id)!;
  const css = `<style>header{display:block}h1{line-height:0;color:var(--foreground);width:min(100%,${b.rest})}h1 svg{width:100%;height:auto;overflow:visible;filter:drop-shadow(0 0 1.4rem #0008)}.open h1{width:${b.open}}@media(prefers-reduced-motion:no-preference){h1{transition:width 700ms cubic-bezier(.3,0,.1,1)}}</style></head>`;
  return page.replace("</head>", `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(b.mark)}">${css}`).replace(/<link rel="icon" href="icons[^>]*>/, "").replace(/<header>[\s\S]*?<\/header>/, `<header><h1 aria-label="${b.name}">${word(b, 'aria-hidden="true"')}</h1></header>`).replaceAll("<title>music to my ai</title>", `<title>${b.name}</title>`); };
const sheet = () => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>four brands</title><style>
:root{color-scheme:dark}body{margin:0;background:#040405;color:#fafafa;font:1.125rem/1.6 Georgia,serif}section{max-width:64rem;margin:0 auto;padding:4rem 1.5rem;display:grid;gap:1.75rem}
section+section{border:0}.w{display:flex;align-items:center;min-height:9rem}.w svg{height:auto;max-width:100%}.row{display:flex;flex-wrap:wrap;gap:1.5rem;align-items:center}.row>svg,.bar svg{display:block;flex:none}
.bar{display:flex;align-items:center;gap:.7rem;padding:.55rem .9rem;font:13px ui-monospace,monospace}.l{background:#dfe1e5;color:#222}.d{background:#292a2d;color:#ddd}p{margin:0;color:#aaa}a{color:#d4fd80;font:.8125rem ui-monospace,monospace}
</style>${BRANDS.map((b) => { const m = (n: number) => b.mark.replace("<svg ", `<svg width="${n}" height="${n}" `); return `<section id="${b.id}"><div class="w">${word(b, `style="width:${b.id === "tutti" ? "24rem" : "52rem"}"`)}</div><p>${b.from}</p><div class="row">${m(128)}${m(48)}${m(32)}${m(16)}<span class="bar l">${m(16)} ${b.name}</span><span class="bar d">${m(16)} ${b.name}</span><a href="/${b.id}/">see it in the room</a></div></section>`; }).join("")}`;
Bun.serve({ port: 4502, async fetch(q) { const path = decodeURIComponent(new URL(q.url).pathname); if (path.includes("..")) return new Response("no", { status: 400 });
  const html = (s: string) => new Response(s, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
  if (path === "/") return html(sheet()); const [, id, ...rest] = path.split("/"); if (!BRANDS.some((b) => b.id === id)) return new Response("nothing here", { status: 404 });
  if (path === `/${id}`) return Response.redirect(`/${id}/`); if (!rest.join("/")) return html(room(id!)); const f = Bun.file(`dist-site/${rest.join("/")}`); return (await f.exists()) ? new Response(f) : new Response("nothing here", { status: 404 }); } });
