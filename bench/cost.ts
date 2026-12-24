/**
 * What reading the page costs the page. A conversation of 200 messages, one
 * more being written into it, a sidebar that won't sit still.
 *
 *   bun bench/cost.ts [path to another src/sites, to compare]
 */
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { browser } from "./drive";

const versions: Record<string, string> = { now: resolve("src/sites") };
if (process.argv[2]) versions.other = resolve(process.argv[2]);
await mkdir(".out/cost", { recursive: true });
for (const [name, dir] of Object.entries(versions)) {
  await Bun.write(`.out/cost/${name}.entry.ts`, `import { Watcher } from ${JSON.stringify(`${dir}/watch`)}; import { pageFor } from ${JSON.stringify(`${dir}/pages`)}; Object.assign(window, { Watcher, pageFor });`);
  await Bun.build({ entrypoints: [`.out/cost/${name}.entry.ts`], outdir: ".out/cost", naming: `${name}.js`, format: "iife", target: "browser" });
}

/** Runs in the page. */
async function measure(id: string, turns: number, pieces: number): Promise<object> {
  const w = window as any;
  const words = "the page is long and the model goes on about it at some length because it was asked to ";
  const line = `<span class="k">const</span> <span class="n">x</span> <span class="o">=</span> <span class="f">call</span><span>(</span><span class="s">"y"</span><span>);</span>\n`;
  const body = `<p>${words.repeat(3)}</p><p>${words}<strong>and</strong> ${words}<code>so</code></p><ul>${`<li>${words}</li>`.repeat(6)}</ul><pre><div>ts<button>Copy</button></div><code>${line.repeat(60)}</code></pre><p>${words}</p>`;
  const shell = (n: number, inner: string, on: boolean): string =>
    id === "claude" ? `<div class="turn"><div data-is-streaming="${on}"><div class="font-claude-response">${inner}</div></div></div>`
    : id === "chatgpt" ? `<article data-testid="conversation-turn-${n}"><div data-message-author-role="assistant"><div class="markdown prose">${inner}</div></div>${on ? "" : '<button data-testid="copy-turn-action-button">Copy</button>'}</article>`
    : `<div class="turn"><div class="response"><div class="markdown">${inner}</div></div></div>`;
  let html = "";
  for (let n = 0; n < turns; n += 2) html += `<div class="user-turn"><div data-message-author-role="user">${words}</div></div>${shell(n, body, false)}`;
  document.body.innerHTML = `<nav>${"<a>an old chat</a>".repeat(200)}</nav><div id="side"></div><main>${html}</main><button data-testid="stop-button" aria-label="Stop">x</button>`;

  let spent = 0;
  let runs = 0;
  const most: number[] = [];
  const inner = w.Watcher.prototype;
  let depth = 0;
  for (const name of ["changed", "look", "settle"]) {
    const real = inner[name];
    inner[name] = function (...a: unknown[]) {
      const t = performance.now();
      depth++;
      try {
        return real.apply(this, a);
      } finally {
        if (--depth === 0) {
          const ms = performance.now() - t;
          spent += ms;
          runs++;
          most.push(ms);
        }
      }
    };
  }
  let heard = 0;
  const watcher = new w.Watcher(w.pageFor({ id }), { begin() {}, arrive() { heard++; }, end() {} });
  const stop = watcher.start();
  document.querySelector("main")!.insertAdjacentHTML("beforeend", shell(turns, "<p></p>", true));
  const last = [...document.querySelectorAll("main p")].at(-1)!;
  const t0 = performance.now();
  for (let i = 0; i < pieces; i++) {
    last.append("another piece of it ");
    if (i % 3 === 0) document.getElementById("side")!.innerHTML = `<div>history item ${i}</div>`;
    await new Promise((r) => setTimeout(r, 30));
  }
  const wall = performance.now() - t0;
  stop();
  most.sort((a, b) => a - b);
  const p = (q: number): number => +most[Math.floor(most.length * q)]!.toFixed(3);
  return { site: id, elements: document.querySelectorAll("*").length, heard, runs, "ms per piece": +(spent / pieces).toFixed(3), median: p(0.5), p95: p(0.95), "% of a core": +((spent / wall) * 100).toFixed(2) };
}

const b = await browser();
console.log(b.version, "load", (await import("node:os")).loadavg()[0]!.toFixed(0));
try {
  for (const name of Object.keys(versions)) {
    const rows: object[] = [];
    for (const id of ["claude", "chatgpt", "gemini"]) {
      const t = await b.open("data:text/html,<body></body>");
      await t.evaluate(await Bun.file(`.out/cost/${name}.js`).text());
      rows.push(await t.evaluate(`(${measure.toString()})(${JSON.stringify(id)}, 200, 200)`));
      await t.close();
    }
    console.log(name);
    console.table(rows);
  }
} finally {
  await b.close();
}
