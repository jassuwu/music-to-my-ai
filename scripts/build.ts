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
export async function bundle(entrypoints: string[], outdir: string, minify = false): Promise<void> {
  const result = await Bun.build({ entrypoints, outdir, target: "browser", format: "iife", naming: "[name].js", minify });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
}

/** manifest.json has everything except the list of sites, which lives in src/sites. */
export async function manifest(): Promise<Record<string, unknown>> {
  const m = await Bun.file("manifest.json").json();
  const matches = SITES.flatMap((s) => [`https://${s.host}/*`, ...(s.host.split(".").length === 2 ? [`https://*.${s.host}/*`] : [])]);
  return { ...m, content_scripts: [{ matches, js: ["content.js"], run_at: "document_idle" }] };
}

if (import.meta.main) {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await bundle(
    ["src/extension/content.ts", "src/extension/background.ts", "src/extension/player.ts", "src/stage/worklet.ts", "src/popup/popup.ts"],
    OUT,
  );
  await Bun.write(`${OUT}/manifest.json`, JSON.stringify(await manifest(), null, 2));
  await cp("src/extension/player.html", `${OUT}/player.html`);
  await cp("src/popup/popup.html", `${OUT}/popup.html`);
  await cp("src/popup/popup.css", `${OUT}/popup.css`);
  await cp("assets/icons", `${OUT}/icons`, { recursive: true, filter: (f) => !f.endsWith(".svg") });
  await copyPacks(CHOICES, OUT);
  console.log(`built ${OUT}/  (chrome://extensions, developer mode, load unpacked, pick ${OUT})`);
}
