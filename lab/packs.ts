/** Packs for bun: the shipped files, decoded by ffmpeg. The browser uses its own decoder. */
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import type { Pack, Zone } from "../src/core/types";

const ROOT = join(import.meta.dir, "..");

export function rms(channels: readonly Float32Array[], frames: number): number {
  let sum = 0;
  let count = 0;
  for (const c of channels) {
    const n = Math.min(c.length, frames);
    for (let i = 0; i < n; i++) sum += c[i]! * c[i]!;
    count += n;
  }
  return 10 * Math.log10(sum / Math.max(1, count) + 1e-12);
}

async function decode(file: string, rate: number): Promise<Float32Array[]> {
  const probe = Bun.spawnSync(["ffprobe", "-v", "error", "-show_entries", "stream=channels", "-of", "csv=p=0", file]);
  const channels = Number(probe.stdout.toString().trim()) || 1;
  const p = Bun.spawnSync(["ffmpeg", "-v", "error", "-i", file, "-f", "f32le", "-ar", String(rate), "-"], { maxBuffer: 1 << 28 });
  if (p.exitCode !== 0) throw new Error(`ffmpeg could not read ${file}: ${p.stderr.toString()}`);
  const raw = new Float32Array(p.stdout.buffer, p.stdout.byteOffset, p.stdout.byteLength >> 2);
  const n = Math.floor(raw.length / channels);
  return Array.from({ length: channels }, (_, c) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = raw[i * channels + c]!;
    return out;
  });
}

const cache = new Map<string, Promise<Pack>>();

export function loadPack(id: string): Promise<Pack> {
  let it = cache.get(id);
  if (!it) cache.set(id, (it = read(id)));
  return it;
}

async function read(id: string): Promise<Pack> {
  const path = [`assets/packs/${id}/pack.json`, `lab/packs/${id}/pack.json`].map((p) => join(ROOT, p)).find(existsSync);
  if (!path) throw new Error(`no pack called ${id}`);
  const json = await Bun.file(path).json();
  const dir = json.from ? join(dirname(path), json.from) : dirname(path);
  const zones: Zone[] = [];
  for (const z of json.zones) {
    const channels = await decode(join(dir, z.file), json.rate);
    zones.push({ root: z.root, vel: z.vel, take: z.take ?? 0, kind: z.kind ?? "note", channels, level: z.level ?? rms(channels, json.rate * 0.4) });
  }
  return { id, rate: json.rate, zones };
}

export async function loadPacks(ids: readonly string[]): Promise<Map<string, Pack>> {
  return new Map(await Promise.all(ids.map(async (id) => [id, await loadPack(id)] as const)));
}
