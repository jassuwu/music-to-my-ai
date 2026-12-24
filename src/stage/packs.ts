import type { Pack, Zone } from "../core/types";

/** Fetch and decode one pack. The files are ours, next to the code. */
export async function fetchPack(id: string, url: (path: string) => string, ctx: BaseAudioContext): Promise<Pack> {
  const at = (file: string): string => url(`packs/${id}/${file}`);
  const json = (await (await fetch(at("pack.json"))).json()) as {
    zones: (Omit<Zone, "channels" | "take" | "kind"> & { file: string; take?: number; kind?: Zone["kind"] })[];
  };
  const zones = await Promise.all(
    json.zones.map(async (z): Promise<Zone | null> => {
      try {
        const audio = await ctx.decodeAudioData(await (await fetch(at(z.file))).arrayBuffer());
        const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c).slice());
        return { ...z, take: z.take ?? 0, kind: z.kind ?? "note", channels };
      } catch {
        return null; // One missing note: its neighbour covers for it.
      }
    }),
  );
  const heard = zones.filter((z) => z !== null);
  // None of them, and the browser can't play these at all. Better said than played as silence.
  if (heard.length === 0) throw new Error(`nothing in ${id} would play`);
  return { id, rate: ctx.sampleRate, zones: heard };
}
