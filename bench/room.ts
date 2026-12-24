/**
 * Whether the instruments in the room are the ones you can hear: each comes in
 * on a note of its own, is only here while it has something to play or has only
 * just stopped, and there's nobody left at the end.
 *
 *   bun run site --serve
 *   CHROME=/path/to/a/headless/chrome bun bench/room.ts [text to paste instead]
 */
import type { Gesture } from "../src/core/types";
import { browser } from "./drive";

const own = process.argv.slice(2).join(" ");
const chrome = await browser([]);
const page = await chrome.open("http://localhost:4500/", [1280, 800]);
await Bun.sleep(3000);
await page.evaluate(`(() => {
  const room = document.querySelector("#room").room;
  window.wrote = []; window.saw = [];
  const hear = room.hear.bind(room);
  room.hear = (g) => { wrote.push(...g); hear(g); };
  let was = "";
  (function look() {
    const here = [...room.here].sort().join(" ");
    if (here !== was) saw.push({ at: room.now(), here: here ? here.split(" ") : [] });
    was = here;
    requestAnimationFrame(look);
  })();
})()`);
if (own) await page.evaluate(`field.value = ${JSON.stringify(own)}; field.dispatchEvent(new Event("input")); own.requestSubmit(); 0`);
else await page.evaluate(`document.querySelector("#play").click(), 0`);
for (let i = 0; i < 600; i++) {
  await Bun.sleep(100);
  if (await page.evaluate<boolean>(`document.querySelector("#play").textContent.includes("again")`)) break;
}
await Bun.sleep(9000);
const { wrote, saw } = JSON.parse(await page.evaluate<string>("JSON.stringify({ wrote, saw })")) as { wrote: (Gesture & { hold: number | null })[]; saw: { at: number; here: string[] }[] };
await chrome.close();

const notes = wrote.flatMap((g) => (g.type === "note" && g.who && g.art !== "off" && g.art !== "lean" ? [{ who: g.who as string, at: g.at }] : []));
const ins: number[] = [];
let strangers = 0;
saw.forEach(({ at, here }, i) => {
  const before = [...(saw[i - 1]?.here ?? [])];
  for (const who of here) {
    const k = before.indexOf(who);
    if (k >= 0) before.splice(k, 1);
    else {
      const late = at - Math.max(...notes.filter((n) => n.who === who && n.at <= at + 0.001).map((n) => n.at));
      ins.push(late);
      if (late > 0.1) strangers++;
    }
  }
});
ins.sort((a, b) => a - b);
const last = Math.max(...notes.map((n) => n.at));
const empty = saw.at(-1)!;
const ok = ins.length > 0 && strangers === 0 && empty.here.length === 0;
console.log(`${ins.length} came in, half of them within ${(ins[ins.length >> 1]! * 1000).toFixed(0)} ms of their note, the latest ${(ins.at(-1)! * 1000).toFixed(0)} ms. at most ${Math.max(...saw.map((s) => s.here.length))} at once, ${new Set(saw.flatMap((s) => s.here)).size} kinds. ${empty.here.length ? `still here: ${empty.here.join(", ")}` : `empty ${(empty.at - last).toFixed(1)} s after the last note was started`}`);
process.exit(ok ? 0 : 1);
