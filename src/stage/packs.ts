import type { Pack, Zone } from "../core/types";

/** Fetch and decode one pack. The files are ours, next to the code. */
export async function fetchPack(id: string, url: (path: string) => string, ctx: BaseAudioContext): Promise<Pack> {
  const at = (file: string): string => url(`packs/${id}/${file}`);
  const json = (await (await fetch(at("pack.json"))).json()) as {
    zones: { file: string; root: number; vel: number; take?: number; kind?: Zone["kind"]; level: number }[];
  };
  const zones = await Promise.all(
    json.zones.map(async (z): Promise<Zone | null> => {
      try {
        const audio = await ctx.decodeAudioData(await (await fetch(at(z.file))).arrayBuffer());
        const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c).slice());
        return { root: z.root, vel: z.vel, take: z.take ?? 0, kind: z.kind ?? "note", channels, level: z.level };
      } catch {
        return null; // One missing note: its neighbour covers for it.
      }
    }),
  );
  return { id, rate: ctx.sampleRate, zones: zones.filter((z) => z !== null) };
}
