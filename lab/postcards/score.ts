/**
 * bun lab/postcards/score.ts <reply> [--seed n] [--site pace] [--near 0..1] [--tired 0..1]
 *
 * What was written, to be read: one line a stroke, a column a player. The number
 * after a note is how hard. `|` in the margin is the low hand's.
 */
import { parseArgs } from "node:util";
import { AT_HAND, type Note } from "../../src/core/types";
import { Postcards, spell } from "../../src/directions/postcards/composer";
import { compose } from "../../src/stage/perform";
import { events, recording } from "../streams";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { seed: { type: "string", default: "1" }, site: { type: "string" }, near: { type: "string", default: "1" }, tired: { type: "string", default: "0" }, talk: { type: "string", default: "1" } },
});
const rec = await recording(positionals[0] ?? "question", values.site ? { site: values.site } : {});
const heard = events(rec, 0.5, rec.id, Number(values.talk));
const c = new Postcards(Number(values.seed));
const said: [number, string][] = [];
c.trace = (at, what) => said.push([at, what]);
const notes = compose(c, heard, () => ({ ...AT_HAND, near: Number(values.near), tired: Number(values.tired) }), 9).filter((g): g is Note => g.type === "note");
const causes = new Map(heard.map((e) => [e.at, e]));
const lines: Note[][] = [];
for (const n of notes) {
  const last = lines[lines.length - 1];
  if (last && last[0]!.cause === n.cause) last.push(n);
  else lines.push([n]);
}
let before = 0;
let k = 0;
for (const l of lines) {
  const at = l[0]!.at;
  const talk: string[] = [];
  while (k < said.length && said[k]![0] <= at + 1e-6) talk.push(said[k++]![1]);
  const col = (who: number): string => l.filter((n) => n.hint!.who === who).map((n) => `${n.at - at > 0.02 ? "·" : ""}${spell(n.midi)}${n.role === "bass" ? "_" : n.role === "color" ? "*" : ""}${Math.round(n.vel * 100)}`).join(" ");
  const e = causes.get(l[0]!.cause);
  const text = e?.type === "stroke" ? `${e.chars}c ${e.place === "prose" ? "" : e.place}${e.opens ? " OPEN" : ""}${["clause", "sentence", "question", "line"].includes(e.stop) ? ` ${e.stop}` : ""}${e.asking ? " ?" : ""}` : (e?.type ?? "");
  const lag = Math.round((at - l[0]!.cause) * 1000);
  console.log(`${at.toFixed(2).padStart(6)} +${(at - before).toFixed(2)} ${col(1).includes(" ") || col(1) ? "|" : " "} ${col(1).padEnd(13)} ${col(0).padEnd(24)} ${col(2).padEnd(17)} ${text.padEnd(18)} ${lag > 1 ? `${lag}ms ` : ""}${talk.join(", ")}`);
  before = at;
}
