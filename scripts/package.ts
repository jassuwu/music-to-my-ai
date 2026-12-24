/**
 * The zip. The same one for a GitHub release and for the Chrome Web Store:
 * manifest at the root, nothing in it that the extension doesn't use.
 *
 *   bun run package
 */
import { mkdir, rm } from "node:fs/promises";
import { $ } from "bun";

await $`bun run scripts/check.ts`;
await $`bun run scripts/build.ts`;
const { version, name } = await Bun.file("manifest.json").json();
const zip = `${name.replace(/\s+/g, "-")}-${version}.zip`;
await mkdir("release", { recursive: true });
await rm(`release/${zip}`, { force: true });
// -X leaves out macOS attributes, which would put a __MACOSX/ folder in every copy.
await $`zip -r -X ../release/${zip} . -x .DS_Store`.cwd("dist").quiet();
console.log(`release/${zip}  ${(Bun.file(`release/${zip}`).size / 1024 / 1024).toFixed(2)} MB`);
