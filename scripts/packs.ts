import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Direction } from "../src/core/types";

export interface PackFile {
  readonly id: string;
  readonly rate: number;
  readonly source: string;
  readonly url: string;
  readonly licence: string;
  readonly zones: readonly { readonly file: string; readonly root: number; readonly vel: number; readonly level?: number }[];
}

export const packDir = (id: string): string => `assets/packs/${id}`;

export const readPack = async (id: string): Promise<PackFile> => (await Bun.file(join(packDir(id), "pack.json")).json()) as PackFile;

export const packIds = (directions: readonly Direction[]): string[] => [...new Set(directions.flatMap((d) => d.packs))];

/** Only what the player fetches: the list and the notes on it. */
export async function copyPacks(directions: readonly Direction[], out: string): Promise<void> {
  for (const id of packIds(directions)) {
    const pack = await readPack(id);
    // Without one the volume isn't a number, and that isn't a quiet note. It's no sound at all, from anything.
    const lost = pack.zones.filter((z) => !Number.isFinite(z.level));
    if (lost.length) throw new Error(`${id}: ${lost.map((z) => z.file).join(", ")} doesn't say how loud it is`);
    await mkdir(`${out}/packs/${id}`, { recursive: true });
    await Promise.all(pack.zones.map((z) => cp(join(packDir(id), z.file), `${out}/packs/${id}/${z.file}`)));
    await Bun.write(`${out}/packs/${id}/pack.json`, JSON.stringify(pack));
  }
}
