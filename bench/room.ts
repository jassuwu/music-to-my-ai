/**
 * Whether the instruments in the room are the ones you can hear: each comes in
 * on a note of its own, there's one for every part that's playing, and there's
 * nobody left at the end.
 *
 *   bun run site --serve
 *   CHROME=/path/to/a/headless/chrome bun bench/room.ts [--voice piano] [text to paste instead]
 */
import { parseArgs } from "node:util";
import { held } from "../lab/score";
import type { Gesture } from "../src/core/types";
import { browser } from "./drive";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { voice: { type: "string", default: "orchestra" } } });
const solo = values.voice === "orchestra" ? undefined : values.voice!;
const own = positionals.join(" ");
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
await page.evaluate(`voice.value = ${JSON.stringify(values.voice)}; voice.dispatchEvent(new Event("change")); 0`);
if (own) await page.evaluate(`field.value = ${JSON.stringify(own)}; field.dispatchEvent(new Event("input")); own.requestSubmit(); 0`);
else await page.evaluate(`document.querySelector("#play").click(), 0`);
for (let i = 0; i < 600; i++) {
  await Bun.sleep(100);
  if (await page.evaluate<boolean>(`document.querySelector("#play").textContent.includes("again")`)) break;
}
await Bun.sleep(9000);
const { wrote, saw } = JSON.parse(await page.evaluate<string>("JSON.stringify({ wrote, saw })")) as { wrote: Gesture[]; saw: { at: number; here: string[] }[] };
await chrome.close();

// One voice doesn't sign its notes. And a note held until further notice has no length in json.
const all = wrote.map((g) => (g.type === "note" ? { ...g, hold: (g.hold as number | null) ?? Infinity, ...(solo && { who: solo }) } : g) as Gesture).sort((a, b) => a.at - b.at);
const notes = all.flatMap((g) => (g.type === "note" && g.who && g.art !== "off" && g.art !== "lean" ? [{ who: g.who as string, at: g.at }] : []));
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

// How many of each there should be: one for every desk that's holding a note, and one more if there are short ones.
const parts = held(all).map((h) => ({ who: h.note.who as string, line: h.note.hint?.["line"], from: h.from, to: h.to }));
const during = (who: string, from: number, to: number): (number | undefined)[] => {
  const desks = [...new Set(parts.filter((p) => p.who === who && p.from <= to && p.to >= from).map((p) => p.line))];
  return solo ? desks.slice(0, 1) : desks;
};
const wrong = new Map<string, number>();
let looks = 0;
for (let t = notes[0]!.at; t < last; t += 0.1) {
  const here = saw.findLast((s) => s.at <= t)?.here ?? [];
  for (const who of new Set([...here, ...notes.map((n) => n.who)])) {
    const n = here.filter((w) => w === who).length;
    looks++;
    // At least the desks holding a note, or somebody if it's only short ones. At most whoever's played in the last few seconds.
    const now = [t - 0.05, t, t + 0.05].map((x) => during(who, x, x));
    const least = Math.max(Math.min(...now.map((d) => d.filter((l) => l !== undefined).length)), Math.min(1, ...now.map((d) => d.length)));
    if (n < least || n > during(who, t - 2.6, t).length) wrong.set(who, (wrong.get(who) ?? 0) + 1);
  }
}
const off = [...wrong.values()].reduce((a, b) => a + b, 0) / looks;
const ok = ins.length > 0 && strangers === 0 && empty.here.length === 0 && off < 0.01;
console.log(`${ins.length} came in, half of them within ${(ins[ins.length >> 1]! * 1000).toFixed(0)} ms of their note, the latest ${(ins.at(-1)! * 1000).toFixed(0)} ms. at most ${Math.max(...saw.map((s) => s.here.length))} at once, ${new Set(saw.flatMap((s) => s.here)).size} kinds. ${empty.here.length ? `still here: ${empty.here.join(", ")}` : `empty ${(empty.at - last).toFixed(1)} s after the last note was started`}`);
console.log(`the wrong number of something ${(off * 100).toFixed(1)}% of the time${wrong.size ? ` (${[...wrong].map(([w, n]) => `${w} ${(n / 10).toFixed(1)} s`).join(", ")})` : ""}`);
process.exit(ok ? 0 : 1);
