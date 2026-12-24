/**
 * bun src/directions/raga/lab/picture.ts <reply | file.f32> [--hour 10] [--seed 1] [--site pace] [--from 0] [--for 12] [--top 4000]
 *
 * A spectrogram as a png, small enough to look at often. Under it, the wave;
 * ticks where notes were struck (white) or pulled (green).
 */
import { deflateSync } from "node:zlib";
import { parseArgs } from "node:util";
import { fft, play } from "./measure";

function crc(b: Uint8Array): number {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

export function png(rgb: Uint8Array, w: number, h: number): Uint8Array {
  const raw = new Uint8Array((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  const chunk = (name: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    out.set(new TextEncoder().encode(name), 4);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
    return out;
  };
  const head = new Uint8Array(13);
  const v = new DataView(head.buffer);
  v.setUint32(0, w); v.setUint32(4, h);
  head.set([8, 2, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const HEAT = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]];
const heat = (x: number): number[] => {
  const t = Math.max(0, Math.min(0.9999, x)) * (HEAT.length - 1);
  const i = Math.floor(t);
  return [0, 1, 2].map((k) => HEAT[i]![k]! + (HEAT[i + 1]![k]! - HEAT[i]![k]!) * (t - i));
};

export function picture(x: Float32Array, rate: number, o: { from: number; seconds: number; top: number; ticks?: readonly (readonly [number, boolean])[]; w?: number; h?: number }): Uint8Array {
  const { from, seconds, top, ticks = [], w = 1000, h = 440 } = o;
  const strip = 70;
  const N = 4096;
  const rgb = new Uint8Array(w * (h + strip) * 3).fill(10);
  const mags: Float64Array[] = [];
  let max = 0;
  for (let c = 0; c < w; c++) {
    const re = new Float64Array(N);
    const im = new Float64Array(N);
    const at = Math.round((from + (c / w) * seconds) * rate) - N / 2;
    for (let i = 0; i < N; i++) re[i] = (x[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fft(re, im);
    const m = new Float64Array(h);
    for (let y = 0; y < h; y++) {
      const a = ((y / h) * top * N) / rate;
      const b = (((y + 1) / h) * top * N) / rate;
      let e = 0;
      for (let k = Math.floor(a); k <= Math.max(Math.floor(a), Math.ceil(b) - 1); k++) e = Math.max(e, re[k]! ** 2 + im[k]! ** 2);
      m[y] = e;
      if (e > max) max = e;
    }
    mags.push(m);
  }
  const put = (cx: number, y: number, c: number[]): void => {
    if (cx < 0 || cx >= w || y < 0 || y >= h + strip) return;
    rgb.set(c, (y * w + cx) * 3);
  };
  for (let c = 0; c < w; c++) for (let y = 0; y < h; y++) put(c, h - 1 - y, heat(1 + (10 * Math.log10(mags[c]![y]! / max + 1e-12)) / 72));
  let pk = 1e-9;
  for (let i = Math.round(from * rate); i < (from + seconds) * rate; i++) pk = Math.max(pk, Math.abs(x[i] ?? 0));
  for (let c = 0; c < w; c++) {
    let lo = 0;
    let hi = 0;
    for (let i = Math.round((from + (c / w) * seconds) * rate); i < (from + ((c + 1) / w) * seconds) * rate; i++) {
      lo = Math.min(lo, x[i] ?? 0);
      hi = Math.max(hi, x[i] ?? 0);
    }
    for (let y = Math.round(h + strip / 2 - (hi / pk) * (strip / 2 - 6)); y <= h + strip / 2 - (lo / pk) * (strip / 2 - 6); y++) put(c, y, [90, 150, 210]);
  }
  for (const [t, pulled] of ticks) for (let y = h - 8; y < h; y++) put(Math.round(((t - from) / seconds) * w), y, pulled ? [90, 255, 120] : [255, 255, 255]);
  return png(rgb, w, h + strip);
}

if (import.meta.main) {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: { hour: { type: "string", default: "10" }, seed: { type: "string", default: "1" }, site: { type: "string" }, from: { type: "string", default: "0" }, for: { type: "string", default: "12" }, top: { type: "string", default: "4000" }, out: { type: "string" } },
  });
  const what = positionals[0] ?? "essay";
  const range = { from: Number(o.from), seconds: Number(o.for), top: Number(o.top) };
  const out = o.out ?? `.out/${what.split("/").pop()}.png`;
  if (what.endsWith(".f32")) {
    await Bun.write(out, picture(new Float32Array(await Bun.file(what).arrayBuffer()), 48000, range));
  } else {
    const p = await play(what, { hour: Number(o.hour), seed: Number(o.seed), ...(o.site ? { site: o.site } : {}) });
    const mono = p.l.map((v, i) => (v + p.r[i]!) / 2);
    const ticks = p.notes.filter((n) => n.role === "lead").map((n) => [n.at, Boolean(n.hint!.pull)] as const);
    await Bun.write(out, picture(mono, 48000, { ...range, ticks }));
  }
  console.log(out);
}
