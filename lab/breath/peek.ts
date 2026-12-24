/** bun lab/breath/peek.ts <file> <note> : the first half second and the last of one recorded note, by harmonic. */
import { cut, decode, follow } from "./measure";
const [file = "BbClar.pp.C4B4", n = "3", hz = "300"] = process.argv.slice(2);
const x = await decode(`.cache/iowa/${file}.aiff`);
const seg = cut(x);
const [from, to] = seg[Number(n)]!;
console.log(seg.length, "notes; this one", (from / 24000).toFixed(2), (to / 24000).toFixed(2));
const db = (v: number): string => (20 * Math.log10(v + 1e-9)).toFixed(0).padStart(5);
for (const [a, b] of [[from - 7200, from + 9600], [to - 7200, to + 7200]] as const) {
  const t = [1, 3, 5, 7].map((k) => follow(x, a, b, Number(hz) * k, 24000, 0.012));
  for (let i = 0; i < t[0]!.a.length; i += 3) console.log(String(i * 5 - 300).padStart(5), t.map((h) => db(h.a[i]!)).join(""));
  console.log();
}
