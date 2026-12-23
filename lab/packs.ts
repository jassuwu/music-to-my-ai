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

/** Decoded once, kept in .cache: ffmpeg takes a second per file on a busy Mac. */
async function decode(file: string, rate: number): Promise<Float32Array[]> {
  const stat = await Bun.file(file).stat();
  const key = Bun.hash(`${file}:${stat.mtimeMs}:${stat.size}:${rate}`).toString(36);
  const kept = join(ROOT, ".cache/decoded", `${key}.f32`);
  // Two channels always, a mono file twice, so the cache needs no header.
  if (!existsSync(kept)) {
    const probe = Bun.spawn(["ffprobe", "-v", "error", "-show_entries", "stream=channels", "-of", "csv=p=0", file]);
    const mono = (await new Response(probe.stdout).text()).trim() === "1";
    // ffmpeg turns mono down 3 dB when it doubles it. The browser doesn't.
    const pan = mono ? ["-af", "pan=stereo|c0=c0|c1=c0"] : ["-ac", "2"];
    const p = Bun.spawn(["ffmpeg", "-v", "error", "-i", file, ...pan, "-f", "f32le", "-ar", String(rate), "-"], { stderr: "pipe" });
    const bytes = await new Response(p.stdout).arrayBuffer();
    if ((await p.exited) !== 0) throw new Error(`ffmpeg could not read ${file}: ${await new Response(p.stderr).text()}`);
    await Bun.write(kept, bytes);
  }
  // A fresh handle: one that saw the file missing goes on reading it as empty.
  const raw = new Float32Array(await Bun.file(kept).arrayBuffer());
  if (raw.length === 0) throw new Error(`${file} decoded to nothing`);
  const n = raw.length >> 1;
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  let same = true;
  for (let i = 0; i < n; i++) {
    l[i] = raw[i * 2]!;
    r[i] = raw[i * 2 + 1]!;
    if (l[i] !== r[i]) same = false;
  }
  return same ? [l] : [l, r];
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
  for (let i = 0; i < json.zones.length; i += 4) {
    zones.push(
      ...(await Promise.all(
        json.zones.slice(i, i + 4).map(async (z: Omit<Zone, "channels"> & { file: string }): Promise<Zone> => {
          const channels = await decode(join(dir, z.file), json.rate);
          return { root: z.root, vel: z.vel, take: z.take ?? 0, kind: z.kind ?? "note", channels, level: z.level ?? rms(channels, json.rate * 0.4) };
        }),
      )),
    );
  }
  return { id, rate: json.rate, zones };
}

export async function loadPacks(ids: readonly string[]): Promise<Map<string, Pack>> {
  return new Map(await Promise.all(ids.map(async (id) => [id, await loadPack(id)] as const)));
}
