import { join } from "node:path";
import { record, type Recording } from "./replay";

export * from "./replay";

/** One of lab/replies, arriving. */
export async function recording(id: string, over: { site?: string; seed?: number } = {}): Promise<Recording> {
  return record(id, await Bun.file(join(import.meta.dir, "replies", `${id}.md`)).text(), over);
}
