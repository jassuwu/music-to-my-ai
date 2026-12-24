import { join } from "node:path";
import { record, type Recording } from "./replay";

export * from "./replay";

/** One of lab/replies, arriving. Or one of the front page's, which are shorter and written to be big. */
export async function recording(id: string, over: { site?: string; seed?: number } = {}, from = join(import.meta.dir, "replies")): Promise<Recording> {
  return record(id, await Bun.file(join(from, `${id}.md`)).text(), over);
}
export const FRONT = join(import.meta.dir, "../site/replies");
