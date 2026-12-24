/**
 * Listens to assets/packs/orchestra the only way that can be done here: decodes
 * the files that ship and measures them. Exits 1 if anything is wrong.
 *
 *   bun lab/orchestra-check.ts [--all]    --all prints every zone, not just the table
 *
 * Pitch is measured differently from scripts/orchestra.ts (how fast each
 * partial's phase turns, not where its peak is), so one can catch the other.
 */
import { join } from "node:path";
import type { OrchestraZone } from "../scripts/orchestra";
import { Fft } from "./fft";

/** Somewhere else to look, to try the check itself on a broken copy. */
const DIR = process.env.ORCHESTRA_DIR ?? join(import.meta.dir, "../assets/packs/orchestra");
const RATE = 48000;
const pack: { id: string; rate: number; licence: string; zones: OrchestraZone[] } = await Bun.file(join(DIR, "pack.json")).json();

/** Lowest and highest note each has to reach, the widest gap allowed between two recordings, and why if it's over 5. */
const WANT: Record<string, { lo: number; hi: number; gap?: number; takes?: number; stereo?: boolean; layers?: number }> = {
  "violins sus": { lo: 55, hi: 88, stereo: true }, "violins spic": { lo: 55, hi: 88, takes: 2 }, "violins pizz": { lo: 55, hi: 84 },
  "violas sus": { lo: 48, hi: 79, stereo: true }, "violas spic": { lo: 48, hi: 79, takes: 2 }, "violas pizz": { lo: 48, hi: 79 },
  "celli sus": { lo: 36, hi: 74, stereo: true }, "celli spic": { lo: 36, hi: 74, takes: 2 }, "celli pizz": { lo: 36, hi: 69 },
  "basses sus": { lo: 28, hi: 55 }, "basses spic": { lo: 28, hi: 55, takes: 2 }, "basses pizz": { lo: 28, hi: 55 },
  "flute sus": { lo: 60, hi: 96 }, "oboe sus": { lo: 58, hi: 86 }, "clarinet sus": { lo: 50, hi: 89 }, "bassoon sus": { lo: 34, hi: 70 },
  "flute stac": { lo: 69, hi: 96, gap: 7 }, "oboe stac": { lo: 58, hi: 85, gap: 7 }, "clarinet stac": { lo: 50, hi: 85, gap: 8 }, "bassoon stac": { lo: 34, hi: 70, gap: 7 },
  "horn sus": { lo: 36, hi: 79, layers: 2 }, "trombone sus": { lo: 36, hi: 68, layers: 2 }, "trumpet sus": { lo: 55, hi: 84, layers: 2 }, "tuba sus": { lo: 31, hi: 61 },
  "harp pluck": { lo: 28, hi: 98, gap: 7 }, "timpani hit": { lo: 41, hi: 55, gap: 6, layers: 2 }, "timpani roll": { lo: 41, hi: 56, gap: 6 },
  "cymbal swell": { lo: 60, hi: 60 }, "cymbal hit": { lo: 60, hi: 60 }, "glock hit": { lo: 79, hi: 108, gap: 12 },
};

const wrong: string[] = [];
const note: string[] = [];
const fail = (z: { file: string } | string, what: string): void => void wrong.push(`${typeof z === "string" ? z : z.file}: ${what}`);

async function decode(file: string): Promise<Float32Array[]> {
  const probe = Bun.spawn(["ffprobe", "-v", "error", "-show_entries", "stream=channels,sample_rate,codec_name", "-of", "csv=p=0", file]);
  const [codec, rate, channels] = (await new Response(probe.stdout).text()).trim().split(",");
  if (codec !== "opus" || rate !== "48000") fail(file, `is ${codec} at ${rate}`);
  const n = Number(channels);
  const p = Bun.spawn(["ffmpeg", "-v", "error", "-i", file, "-f", "f32le", "-"]);
  const raw = new Float32Array(await new Response(p.stdout).arrayBuffer());
  if ((await p.exited) !== 0 || raw.length === 0) throw new Error(`${file} can't be decoded`);
  return Array.from({ length: n }, (_, c) => Float32Array.from({ length: raw.length / n }, (_, i) => raw[i * n + c]!));
}

const db = (p: number): number => 10 * Math.log10(p + 1e-14);
const mean = (ch: Float32Array[], a: number, b: number): number => {
  let s = 0;
  for (const x of ch) for (let i = a; i < b; i++) s += (x[i] ?? 0) ** 2;
  return s / ch.length / (b - a);
};

/** Average frequency near `hz`: turn it down to nothing, smooth, see how fast what's left goes round.
 * The smoothing is a quarter of the note's own pitch wide, so its other partials cancel. */
function turning(x: Float32Array, a: number, n: number, hz: number, f0 = hz): { cents: number; power: number } {
  const box = Math.max(8, Math.round(RATE / ((hz === f0 ? 0.1 : 0.25) * f0)));
  const hop = Math.max(1, Math.floor(box / 8));
  const m = Math.floor(n / hop);
  let re: Float64Array = new Float64Array(m), im: Float64Array = new Float64Array(m);
  const w = (2 * Math.PI * hz) / RATE;
  for (let b = 0; b < m; b++) for (let i = b * hop; i < (b + 1) * hop; i++) {
    const v = x[a + i] ?? 0;
    re[b]! += v * Math.cos(w * i);
    im[b]! -= v * Math.sin(w * i);
  }
  for (let pass = 0; pass < 2; pass++) {
    const smooth = (q: Float64Array): Float64Array => {
      const out = new Float64Array(Math.max(1, q.length - 7));
      for (let i = 0; i < out.length; i++) for (let j = 0; j < 8; j++) out[i]! += q[i + j] ?? 0;
      return out;
    };
    re = smooth(re);
    im = smooth(im);
  }
  let c = 0, s = 0, p = 0;
  for (let i = 1; i < re.length; i++) {
    c += re[i]! * re[i - 1]! + im[i]! * im[i - 1]!;
    s += im[i]! * re[i - 1]! - re[i]! * im[i - 1]!;
    p += re[i]! ** 2 + im[i]! ** 2;
  }
  const off = (Math.atan2(s, c) * RATE) / (2 * Math.PI * hop);
  return { cents: 1200 * Math.log2(1 + off / hz), power: p / Math.max(1, re.length - 1) / (hop * 64) ** 2 };
}

const F = new Fft(2048);
function spectrum(x: Float32Array, at: number): Float64Array {
  const m = new Float32Array(1024);
  F.mag(x, at, m);
  const out = new Float64Array(24);
  for (let i = 2; i < 700; i++) out[Math.min(23, Math.floor((24 * Math.log2(i / 2)) / Math.log2(350)))]! += m[i]! ** 2;
  return out;
}
/** How different two moments are, dB, counting only bands within 45 dB of the loudest. */
function apart(a: Float64Array, b: Float64Array): number {
  const top = Math.max(...a, ...b) * 10 ** -4.5;
  let s = 0, n = 0;
  a.forEach((v, i) => {
    if (v < top && b[i]! < top) return;
    s += (db(Math.max(v, top)) - db(Math.max(b[i]!, top))) ** 2;
    n++;
  });
  return Math.sqrt(s / Math.max(1, n));
}

/**
 * What a player should do once after decoding, and what the shifted cases below
 * are given: blend the last 5 ms before the loop's end into the 5 ms before its
 * start. Then the two ends are the same samples, whatever the decoder did.
 */
export function mend(x: Float32Array, s: number, e: number, n = 240): void {
  for (let i = 1; i <= n; i++) x[e - i] = x[e - i]! + (x[s - i]! - x[e - i]!) * (1 - (i - 1) / n);
}

interface Row { z: OrchestraZone; seconds: number; channels: number; cents: number; wobble: number; seam: number; spec: number; hiss: number; tick: number; dip: number }
const rows: Row[] = [];

async function check(z: OrchestraZone): Promise<void> {
  const ch = await decode(join(DIR, z.file));
  const n = ch[0]!.length;
  const want = WANT[`${z.inst} ${z.art}`];
  if (!want) return fail(z, "nobody asked for this");
  if (ch.length !== (want.stereo ? 2 : 1)) fail(z, `${ch.length} channels`);
  const held = z.art === "sus" || z.art === "roll";
  const row: Row = { z, seconds: n / RATE, channels: ch.length, cents: 0, wobble: 0, seam: 0, spec: 0, hiss: 0, tick: -99, dip: 0 };
  rows.push(row);

  let peak = 0, dc = 0;
  for (const x of ch) for (const v of x) {
    peak = Math.max(peak, Math.abs(v));
    dc += v;
  }
  if (peak > 0.98) fail(z, `clips (${peak.toFixed(2)})`);
  if (peak < 0.3) fail(z, `very quiet (${peak.toFixed(2)})`);
  if (Math.abs(dc / n / ch.length) > 0.002) fail(z, "has DC");

  const [s, e] = held ? z.loop!.map((t) => Math.round(t * RATE)) as [number, number] : [0, Math.min(n, 0.4 * RATE)];
  const level = db(mean(ch, s, e));
  if (Math.abs(level - z.level) > 0.3) fail(z, `level is ${level.toFixed(1)}, written ${z.level}`);
  // Start: something must be sounding within 25 ms, and it must be ready soon.
  const block = 480;
  const env = Array.from({ length: Math.floor(n / block) }, (_, b) => db(mean(ch, b * block, (b + 1) * block)));
  const steady = held ? level : Math.max(...env);
  const ready = (env.findIndex((d) => d > steady - 6) * block) / RATE;
  if (z.art !== "swell") {
    if (env.findIndex((d) => d > steady - 40) > 2) fail(z, "starts with silence");
    if (held ? ready > 0.3 || z.ready > 0.3 : z.ready > 0.08) fail(z, `slow, ready at ${z.ready}`);
    // Some attacks linger around 6 dB under, so anywhere from 7.5 to 4.5 under will do.
    const passes = (under: number): number => (env.findIndex((d) => d > steady - under) * block) / RATE;
    if (z.ready < passes(7.5) - 0.03 || z.ready > passes(4.5) + 0.03) fail(z, `ready is ${ready.toFixed(3)}, written ${z.ready}`);
  } else if (!z.peak || z.peak > n / RATE) fail(z, "no peak");

  if (z.inst !== "cymbal") {
    const plain = z.inst === "timpani" || z.inst === "glock";
    const hz = 440 * 2 ** ((z.root - 69) / 12);
    const a = held ? s : Math.round((z.ready + (z.inst === "timpani" ? 0.12 : 0.03)) * RATE);
    const len = held ? e - s : Math.min(n - a, Math.round((z.art === "spic" || z.art === "stac" ? 0.28 : 0.8) * RATE));
    let sum = 0, weight = 0;
    const [from, to] = plain ? [1, 1] : z.root < 50 ? [2, 8] : [1, 4];
    const all: { cents: number; power: number; k: number }[] = [];
    for (const x of ch) for (let k = from; k <= to; k++) if (k * hz < 9000) all.push({ ...turning(x, a, len, k * hz, plain ? k * hz : hz * 1.0000001), k });
    const top = Math.max(...all.map((t) => t.power));
    for (const t of all) if (t.power > top * 0.002 && Math.abs(t.cents) < 90) {
      const w = Math.sqrt(t.power * t.k);
      sum += w * t.cents;
      weight += w;
    }
    row.cents = sum / weight;
    if (!(Math.abs(row.cents) < (held ? 15 : 25))) (Math.abs(row.cents) < 40 ? note : wrong).push(`${z.file}: root written ${z.root}, ${weight ? `the other method says ${row.cents.toFixed(0)} cents from that` : "nothing sounds within 90 cents of that"}`);
    const off = (z.root - Math.round(z.root)) * 100;
    if (Math.abs(off) > 35) note.push(`${z.file}: ${off > 0 ? "sharp" : "flat"} by ${Math.abs(off).toFixed(0)} cents before correction (root ${z.root.toFixed(2)})`);
    if (!plain) {
      // The right octave? Energy halfway between the partials means it's really an octave lower, none on the odd ones means higher.
      let on = 0, odd = 0, half = 0;
      for (let k = 1; k <= 10; k++) {
        const p = turning(ch[0]!, a, len, k * hz, hz * 1.0000001).power;
        on += p;
        if (k % 2) odd += p;
        half += turning(ch[0]!, a, len, (k - 0.5) * hz, hz * 1.0000001).power;
      }
      row.hiss = db(on / half);
      if (held && row.hiss < 20) fail(z, `energy between the partials, ${row.hiss.toFixed(0)} dB down: wrong octave or a lot of noise`);
      if (db(odd / on) < -22) fail(z, "only even partials: an octave too low");
    }
  }
  if (!held) return;

  if (!z.loop || e <= s || e + 0.055 * RATE > n) return fail(z, "loop doesn't fit the file");
  if (e - s < 1.55 * RATE) fail(z, `loop is ${((e - s) / RATE).toFixed(2)} s`);
  // Slower than vibrato, going round the loop.
  const L = e - s, B = Math.floor(L / block);
  const p = Array.from({ length: B }, (_, b) => mean(ch, s + b * block, s + (b + 1) * block));
  const H = 15;
  const slow = p.map((_, b) => {
    let v = 0, w = 0;
    for (let j = -H; j <= H; j++) {
      const g = 0.5 + 0.5 * Math.cos((Math.PI * j) / (H + 1));
      v += g * p[(b + j + B) % B]!;
      w += g;
    }
    return db(v / w);
  });
  row.wobble = Math.max(...slow) - Math.min(...slow);
  if (row.wobble > 4) fail(z, `level moves ${row.wobble.toFixed(1)} dB round the loop`);

  // The crossfade is the last quarter second. A partial that dims there dims every time round.
  if (z.art === "sus") {
    const inside = new Float64Array(24), rest = new Float64Array(24);
    let ni = 0, nr = 0;
    for (let at = s; at + 2048 <= e; at += 512) {
      const f = at + 1024 > e - 0.19 * RATE && at + 1024 < e - 0.03 * RATE;
      f ? ni++ : nr++;
      for (const x of ch) spectrum(x, at).forEach((v, i) => { (f ? inside : rest)[i]! += v; });
    }
    const top = Math.max(...rest) / nr;
    rest.forEach((v, i) => { if (v / nr > top * 1e-3) row.dip = Math.min(row.dip, db(inside[i]! / ni) - db(v / nr)); });
    if (row.dip < -6) fail(z, `part of the tone drops ${(-row.dip).toFixed(1)} dB in the crossfade`);
  }

  // The seam, also when a decoder has shifted everything by up to 7 ms.
  for (const shift of [0, 336, -336]) for (let x of ch) {
    const a = s + shift, b = e + shift;
    if (shift) mend((x = x.slice()), a, b);
    const around = new Float32Array(L + 8192);
    for (let i = 0; i < around.length; i++) around[i] = x[a + ((i + L - 4096) % L)]!;
    const jump = (at: number): [number, number, number] => {
      let click = 0;
      for (let i = at - 2; i <= at + 1; i++) click = Math.max(click, Math.abs(around[i]! - 2 * around[i - 1]! + around[i - 2]!));
      return [Math.abs(db(mean([around], at - 1440, at)) - db(mean([around], at, at + 1440))), apart(spectrum(around, at - 2048), spectrum(around, at)), click];
    };
    const [lv, sp, cl] = jump(4096);
    let mostL = 0, mostS = 0, mostC = 0;
    for (let at = 4096 + 2400; at < 4096 + L - 2400; at += 331) {
      const j = jump(at);
      mostL = Math.max(mostL, j[0]);
      mostS = Math.max(mostS, j[1]);
    }
    for (let i = 4096 + 10; i < 4096 + L - 10; i++) mostC = Math.max(mostC, Math.abs(around[i]! - 2 * around[i - 1]! + around[i - 2]!));
    if (shift === 0) {
      row.seam = Math.max(row.seam, lv / Math.max(1, mostL));
      row.spec = Math.max(row.spec, sp / Math.max(1, mostS));
    }
    const when = shift ? ` with a ${shift > 0 ? "late" : "early"} decoder` : "";
    if (lv > Math.max(1.5, mostL * 1.1)) fail(z, `level jumps ${lv.toFixed(1)} dB at the seam${when}, ${mostL.toFixed(1)} elsewhere`);
    if (sp > Math.max(2, mostS * 1.2)) fail(z, `tone jumps ${sp.toFixed(1)} dB at the seam${when}, ${mostS.toFixed(1)} elsewhere`);
    // A step the note's own edges would hide, or one too small to matter: 45 dB under the note.
    let step = 0;
    for (const i of [0, -1]) step = Math.max(step, Math.abs(x[a + i]! - x[b + i]!));
    const under = 20 * Math.log10(step + 1e-9) - level;
    if (shift === 0) row.tick = Math.max(row.tick, under);
    if (cl > mostC * 1.2 && under > -45) fail(z, `clicks at the seam${when}, ${under.toFixed(0)} dB`);
    if (b > n) fail(z, "loop runs out");
  }
}

for (let i = 0; i < pack.zones.length; i += 6) await Promise.all(pack.zones.slice(i, i + 6).map(check));
rows.sort((a, b) => pack.zones.indexOf(a.z) - pack.zones.indexOf(b.z));

if (!/^CC0/.test(pack.licence)) fail("pack.json", `licence is ${pack.licence}`);
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const name = (m: number): string => `${NAMES[Math.round(m) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;
const range = (v: number[], d: number): string => `${Math.min(...v).toFixed(d)}..${Math.max(...v).toFixed(d)}`;
console.log("what             zones  notes          gap  ready        level          off by  wobble  seam   dip  noise  ch-s");
let total = 0;
for (const [key, want] of Object.entries(WANT)) {
  const mine = rows.filter((r) => `${r.z.inst} ${r.z.art}` === key);
  if (mine.length === 0) {
    fail(key, "missing");
    continue;
  }
  const notes = [...new Set(mine.map((r) => Math.round(r.z.root)))].sort((a, b) => a - b);
  const widest = (v: number[]): number => Math.max(0, ...v.slice(1).map((m, i) => m - v[i]!));
  const gap = widest(notes);
  if (gap > (want.gap ?? 5)) fail(key, `nothing for ${gap} semitones`);
  if (notes[0]! > want.lo + 4) fail(key, `lowest is ${name(notes[0]!)}`);
  if (notes.at(-1)! < want.hi - 4) fail(key, `highest is ${name(notes.at(-1)!)}`);
  const layers = [...new Set(mine.map((r) => r.z.vel))].sort();
  if (want.layers && layers.length < want.layers) fail(key, "one layer only");
  for (const v of layers) {
    const g = widest(mine.filter((r) => r.z.vel === v || r.z.vel === 0.6).map((r) => Math.round(r.z.root)).sort((a, b) => a - b));
    if (g > Math.max(7, want.gap ?? 0)) fail(key, `layer ${v} has nothing for ${g} semitones`);
  }
  if (want.takes) for (const m of notes) if (mine.filter((r) => Math.round(r.z.root) === m).length < want.takes) fail(key, `${name(m)} has one take`);
  const sum = mine.reduce((s, r) => s + r.seconds * r.channels, 0);
  total += sum;
  const held = mine[0]!.z.loop;
  console.log([
    key.padEnd(16), String(mine.length).padStart(5), `  ${name(notes[0]!)}-${name(notes.at(-1)!)}`.padEnd(16), String(gap).padStart(2),
    `  ${range(mine.map((r) => r.z.ready), 3)}`.padEnd(14), range(mine.map((r) => r.z.level), 1).padEnd(14),
    Math.max(...mine.map((r) => Math.abs(r.cents))).toFixed(0).padStart(6),
    (held ? Math.max(...mine.map((r) => r.wobble)).toFixed(1) : "-").padStart(8), (held ? Math.max(...mine.map((r) => Math.max(r.seam, r.spec))).toFixed(2) : "-").padStart(6),
    (held ? Math.min(...mine.map((r) => r.dip)).toFixed(1) : "-").padStart(5),
    (held && mine[0]!.hiss ? (-Math.min(...mine.map((r) => r.hiss))).toFixed(0) : "-").padStart(6), sum.toFixed(0).padStart(6),
  ].join(" "));
}
const bytes = pack.zones.reduce((s, z) => s + Bun.file(join(DIR, z.file)).size, 0);
console.log(`\n${rows.length} files, ${(bytes / 1048576).toFixed(2)} MB, ${total.toFixed(0)} channel-seconds`);
console.log("gap: semitones between recordings. off by: cents, the two pitch methods apart. seam: the jump there over the biggest one elsewhere, 1 or less is hidden. dip: dB the weakest part of the tone loses in the crossfade. noise: dB under the note.");
if (bytes > 6 * 1048576) fail("pack", "over 6 MB");
if (total > 480) fail("pack", `${total.toFixed(0)} channel-seconds`);
if (process.argv.includes("--all")) for (const r of rows) console.log(`${r.z.file.padEnd(28)} root ${r.z.root.toFixed(2)} (${r.cents.toFixed(0)})  ${r.seconds.toFixed(2)}s  ${r.z.level} dB  ready ${r.z.ready}  wobble ${r.wobble.toFixed(1)}  seam ${r.seam.toFixed(2)}/${r.spec.toFixed(2)}  noise ${r.hiss.toFixed(0)}  tick ${r.tick.toFixed(0)}  dip ${r.dip.toFixed(1)}`);
if (note.length) console.log(`\nworth knowing:\n${note.map((n) => `  ${n}`).join("\n")}`);
if (wrong.length) {
  console.log(`\nWRONG (${wrong.length}):\n${wrong.map((w) => `  ${w}`).join("\n")}`);
  process.exit(1);
}
console.log("\nnothing wrong");
