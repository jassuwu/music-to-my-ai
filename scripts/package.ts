/**
 * The zip. The same one for a GitHub release and for the Chrome Web Store:
 * manifest at the root, nothing in it that the extension doesn't use.
 *
 *   bun run package
 */
import { mkdir } from "node:fs/promises";
import { $ } from "bun";
import { extension, OUT } from "./build";
import { zip } from "./zip";

await $`bun run scripts/check.ts`;
await extension();
const { version, name } = await Bun.file("manifest.json").json();
const file = `release/${name.replace(/\s+/g, "-")}-${version}.zip`;
await mkdir("release", { recursive: true });
await Bun.write(file, await zip(OUT));
console.log(`${file}  ${(Bun.file(file).size / 1024 / 1024).toFixed(2)} MB`);
