/**
 * bun lab/raga/sargam.ts <reply> [--hour 10] [--seed 1] [--site pace] [--near 1] [--tired 0] [--long]
 *
 * The score, in sargam, one line a phrase. ⌒ a pull with no stroke, (x) touched
 * first, /x slid into from x, >x pulled on to x, ~ shaken, [B..] an open string,
 * | rest. --long gives every note its own line.
 */
import { parseArgs } from "node:util";
import { AT_HAND, type Note, type Scene } from "../../src/core/types";
import { compose } from "../../src/stage/perform";
import { join } from "node:path";
import { events, PACES, recording, stream, type Recording } from "../streams";
import { BAJ, JOR, RagaComposer, TARAF } from "../../src/directions/raga/composer";
import { RAGAS, spell, tune } from "../../src/directions/raga/ragas";

export function near(raga: number, cents: number): string {
  const r = RAGAS[raga]!;
  let best = "?";
  let d = Infinity;
  for (let p = -26; p <= 30; p++) {
    const x = Math.abs(tune(r, p) - cents);
    if (x < d) {
      d = x;
      best = spell(p);
    }
  }
  return d < 0.05 ? best : `${best}${d > 0 ? "+" : ""}`;
}

/** `until`: seconds before the next stroke. Pulls it cuts off aren't shown. */
export function word(n: Note, until = Infinity): string {
  const h = n.hint!;
  const at = n.midi - h.sa!;
  let w = near(h.raga!, at);
  if (h.string! >= TARAF) return `·${w}`;
  if (n.role === "bass" || (h.string !== BAJ && h.string !== JOR)) return `[${w}]`;
  if (h.mute) return h.mute > 0.9 ? "x" : `X${w}`;
  if (h.from !== undefined) w = h.glide! > 0.05 ? `/${near(h.raga!, at + h.from)}${w}` : `(${near(h.raga!, at + h.from)})${w}`;
  if (h.pull) w = `⌒${w}`;
  if (h.rate) w += "~";
  for (let k = 0; h[`to${k}`] !== undefined && h[`at${k}`]! + h[`for${k}`]! * 0.6 < until; k++) w += `>${near(h.raga!, at + h[`to${k}`]!)}`;
  return w;
}

/** The same reply several times over: what a long one sounds like. */
export async function over(id: string, times: number, site = "claude"): Promise<Recording> {
  const text = (await Bun.file(join(import.meta.dir, `../replies/${id}.md`)).text()).split("---\n").slice(2).join("---\n");
  const { pieces, last } = stream(Array(times).fill(text).join("\n\n"), PACES[site]!, 9);
  return { id: `${id} x${times}`, title: "", site, pieces, end: { at: last + PACES[site]!.tell, how: "done" } };
}

if (import.meta.main) {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      hour: { type: "string", default: "10" }, seed: { type: "string", default: "1" }, site: { type: "string" },
      near: { type: "string", default: "1" }, times: { type: "string", default: "1" }, tired: { type: "string", default: "0" }, long: { type: "boolean" },
    },
  });
  const rec = Number(o.times) > 1 ? await over(positionals[0] ?? "essay", Number(o.times), o.site) : await recording(positionals[0] ?? "question", o.site ? { site: o.site } : {});
  const scene: Scene = { ...AT_HAND, hour: Number(o.hour), near: Number(o.near), tired: Number(o.tired) };
  const heard = events(rec, 0.5);
  const seed = Number(o.seed);
  const notes = compose(new RagaComposer(seed), heard, () => scene).filter((g): g is Note => g.type === "note");
  const sa = notes[0]!.hint!.sa!;
  console.log(`${rec.id}, ${rec.site}, ${RAGAS[notes[0]!.hint!.raga!]!.id}, Sa = MIDI ${sa}, ${notes.length} notes in ${rec.end.at.toFixed(1)}s`);
  const why = new Map<number, string>();
  for (const e of heard) {
    const w = e.type === "stroke" ? `${e.place}${e.opens ? " opens" : ""}${e.stop === "none" || e.stop === "word" ? "" : ` ${e.stop}`}${e.asking ? " ?" : ""}` : e.type;
    why.set(e.at, why.has(e.at) ? `${why.get(e.at)} + ${w}` : w);
  }
  const lead = notes.filter((n) => n.role === "lead");
  const until = (n: Note): number => (lead.find((m) => m.at > n.at)?.at ?? Infinity) - n.at;
  let line = "";
  let last = notes[0]!.at;
  let start = last;
  for (const n of notes) {
    if (o.long) {
      console.log(`${n.at.toFixed(2)}  +${(n.at - last).toFixed(2)}  ${word(n, until(n)).padEnd(12)} v${n.vel.toFixed(2)} ${n.role.padEnd(6)} ${why.get(n.cause) ?? ""}`);
      last = n.at;
      continue;
    }
    const gap = n.at - last;
    if (gap > 0.44 || line.length > 120) {
      console.log(`${start.toFixed(1).padStart(5)}  ${line}${gap > 0.44 ? "|" : ""}`);
      line = "";
      start = n.at;
    } else if (gap > 0.3) line += " ";
    line += `${word(n, until(n))} `;
    last = n.at;
  }
  if (line) console.log(`${start.toFixed(1).padStart(5)}  ${line}`);
}
