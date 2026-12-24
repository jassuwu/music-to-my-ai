/**
 * Which sound a new listener hears first.
 *
 *   bun run pick          what there is
 *   bun run pick raga     that one
 *
 * It moves one name to the front of a list, and builds the extension and the site again.
 */
import { CHOICES } from "../src/directions";

const FILE = `${import.meta.dir}/../src/directions/index.ts`;
const LIST = /(export const CHOICES[^=]*= \[)([^\]]*)(\];)/;

/** The source with one name moved to the front. */
export function front(source: string, id: string, ids: readonly string[]): string {
  const m = LIST.exec(source);
  const names = m?.[2]!.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const at = ids.indexOf(id);
  if (names.length !== ids.length || at < 0) throw new Error(`no sound called ${id}. there's ${ids.join(", ")}`);
  const order = [names[at]!, ...names.filter((_, i) => i !== at)];
  return source.replace(LIST, `$1${order.join(", ")}$3`);
}

if (import.meta.main) {
  const id = process.argv[2];
  if (!id) console.log(CHOICES.map((d, i) => `${i === 0 ? "→" : " "} ${d.id.padEnd(10)} ${d.name}`).join("\n"));
  else {
    try {
      await Bun.write(FILE, front(await Bun.file(FILE).text(), id, CHOICES.map((d) => d.id)));
      // In a process of its own, because this one has already read the old list.
      for (const what of ["build", "site"]) if ((await Bun.spawn(["bun", "run", what], { cwd: `${import.meta.dir}/..`, stdout: "ignore", stderr: "inherit" }).exited) !== 0) throw new Error(`${id} goes first, but bun run ${what} didn't work.`);
      console.log(`${id} goes first now, in dist/ and on the site.`);
    } catch (e) {
      console.error((e as Error).message);
      process.exit(1);
    }
  }
}
