/**
 * Build. No bundler framework: an extension is a folder of files. One
 * self-contained script per part, plain filenames, and a copy of the notes.
 *
 *   bun run build     one shot, into dist/
 *   bun run dev       again on every change
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { copyPacks } from "./packs";
import { CHOICES } from "../src/directions";
import { SITES } from "../src/sites";

export const OUT = "dist";
export async function bundle(entrypoints: string[], outdir: string, minify = false, format: "iife" | "esm" = "iife"): Promise<void> {
  const result = await Bun.build({ entrypoints, outdir, target: "browser", format, naming: "[name].js", minify });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
}

/** manifest.json has everything except the list of sites, which lives in src/sites. */
export async function manifest(): Promise<Record<string, unknown>> {
  const m = await Bun.file("manifest.json").json();
  const matches = SITES.map((s) => `https://${s.host}/*`);
  return { ...m, content_scripts: [{ matches, js: ["content.js"], run_at: "document_idle" }] };
}

/** The extension, as a folder Chrome can load. */
export async function extension(out = OUT): Promise<void> {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await bundle(
    ["src/extension/content.ts", "src/extension/background.ts", "src/extension/player.ts", "src/stage/worklet.ts", "src/popup/popup.ts"],
    out,
  );
  await Bun.write(`${out}/manifest.json`, JSON.stringify(await manifest(), null, 2));
  await cp("src/extension/player.html", `${out}/player.html`);
  await cp("src/popup/popup.html", `${out}/popup.html`);
  await cp("src/popup/popup.css", `${out}/popup.css`);
  await cp("assets/icons", `${out}/icons`, { recursive: true, filter: (f) => !f.endsWith(".svg") });
  await cp("LICENSE", `${out}/LICENSE`);
  await copyPacks(CHOICES, out);
}

if (import.meta.main) {
  await extension();
  console.log(`built ${OUT}/  (chrome://extensions, developer mode, load unpacked, pick ${OUT})`);
}
