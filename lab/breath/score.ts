/**
 * bun lab/breath/score.ts <reply> [--seed n] [--site pace] [--near 0..1]
 *
 * The four parts as a musician would want them: one line per onset, what every
 * chair is holding, who just moved, how the top sits on the bottom, and why.
 */
import { parseArgs } from "node:util";
import { AT_HAND, type Note } from "../../src/core/types";
import { BreathComposer } from "../../src/directions/breath/compose";
import { compose } from "../../src/stage/perform";
import { name } from "../ears";
import { events, recording } from "../streams";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { seed: { type: "string", default: "1" }, site: { type: "string" }, near: { type: "string", default: "1" }, tired: { type: "string", default: "0" } } });
const rec = await recording(positionals[0] ?? "essay", values.site ? { site: values.site } : {});
const ev = events(rec, 0.5);
const c = new BreathComposer(Number(values.seed));
const why: [number, string][] = [];
c.trace = (at, what) => why.push([at, what]);
const g = compose(c, ev, () => ({ ...AT_HAND, near: Number(values.near), tired: Number(values.tired) }));
const hold: (Note | null)[] = [null, null, null, null, null];
let shown = 0;
console.log("  time lag  S     A     T     B     X");
const groups = new Map<number, Note[]>();
for (const n of g) if (n.type === "note") {
  const key = [...groups.keys()].find((k) => Math.abs(k - n.at) < 0.02) ?? n.at;
  groups.set(key, [...(groups.get(key) ?? []), n]);
}
for (const [at, ns] of groups) {
  while (shown < why.length && why[shown]![0] <= at + 0.02) console.log(`        -- ${why[shown++]![1]}`);
  const now = new Set<number>();
  for (const n of ns) {
    const h = n.hint ?? {};
    for (let i = 0; i < 5; i++) if (((h.leave ?? 0) >> i) & 1) hold[i] = null;
    hold[h.chair ?? 0] = n;
    now.add(h.chair ?? 0);
  }
  const e = ev.find((x) => x.at === ns[0]!.cause);
  const cell = hold.map((n, i) => (n ? `${name(n.midi)}${now.has(i) ? (n.vel > 0.5 ? "!" : "'") : " "}` : "").padEnd(6)).join("");
  const cents = hold.map((n) => (n ? String(Math.round((n.midi - Math.round(n.midi)) * 100)) : ".")).join(" ");
  const said = e?.type === "stroke" ? `${e.place}${e.opens ? "*" : ""} ${e.chars}c ${e.stop === "none" || e.stop === "word" ? "" : e.stop}${e.asking ? " asking" : ""}` : e ? `END ${e.type === "end" ? e.how : ""}` : "?";
  console.log(`${at.toFixed(2).padStart(6)} ${String(Math.round((at - ns[0]!.cause) * 1000)).padStart(3)}  ${cell} ${cents.padEnd(18)} ${said}`);
}
for (const x of g) if (x.type === "damp") console.log(`${x.at.toFixed(2)} damp ${x.over}`);
