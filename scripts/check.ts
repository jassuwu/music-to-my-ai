/**
 * The things two files have to agree on, and the promises nobody would notice
 * being broken.
 *
 *   bun run check           everything
 *   bun run check v2.0.0    and a tag matches the version
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CHOICES } from "../src/directions";
import { packDir, packIds, readPack } from "./packs";

const problems: string[] = [];
const fail = (message: string): number => problems.push(message);

const manifest = await Bun.file("manifest.json").json();
const pkg = await Bun.file("package.json").json();
if (manifest.version !== pkg.version) fail(`manifest.json says ${manifest.version}, package.json says ${pkg.version}`);
const tag = process.argv[2]?.replace(/^refs\/tags\//, "").replace(/^v/, "");
if (tag && tag !== manifest.version) fail(`tag v${tag} isn't manifest.json's ${manifest.version}`);

/* It asks for two things. Neither shows a warning. A third needs a very good reason. */
const asks = JSON.stringify([...manifest.permissions].sort());
if (asks !== '["offscreen","storage"]' || manifest.host_permissions || manifest.optional_permissions) fail(`permissions grew: ${asks}`);

/* No web page can talk to it or see it, and the browser itself won't let it call out. */
for (const door of ["web_accessible_resources", "externally_connectable"]) if (manifest[door]) fail(`manifest.json has ${door}: web pages could tell it's there`);
if (!/default-src 'none'.*connect-src 'self'/.test(manifest.content_security_policy?.extension_pages ?? "")) fail("the content security policy lets it talk to someone");

/* It sends nothing anywhere: no address but its own files, no way to send. */
for await (const file of new Bun.Glob("src/**/*.{ts,html,css}").scan(".")) {
  const text = await Bun.file(file).text();
  for (const m of text.matchAll(/\b(XMLHttpRequest|sendBeacon|WebSocket|EventSource|RTCPeerConnection|importScripts)\b|\bfetch\(|https?:\/\/[^\s"'`)]+/g)) {
    // The terminal's page asks its own server which folder an agent is in. That one address, and no other.
    const where = file === "src/listen/page.ts" && text.startsWith("fetch(`/where?${id}`)", m.index);
    const fine = (m[0] === "fetch(" && file === "src/stage/packs.ts") || where || (file.startsWith("src/listen/") && /localhost|127\.0\.0\.1|EventSource/.test(m[0]));
    if (!fine) fail(`${file} mentions ${m[0]}`);
  }
}

/* A missing note is covered by its neighbour, which is exactly why it would ship unnoticed. */
for (const id of packIds(CHOICES)) {
  const pack = await readPack(id);
  if (!pack.licence || !pack.url || !pack.source) fail(`pack ${id} doesn't say where it came from or on what terms`);
  for (const z of pack.zones) if (!existsSync(join(packDir(id), pack.from ?? ".", z.file))) fail(`pack ${id} is missing ${z.file}`);
}
for (const path of Object.values(manifest.icons) as string[]) if (!existsSync(`assets/${path}`)) fail(`no icon at assets/${path}`);

if (problems.length > 0) {
  console.error(problems.map((p) => `  ✗ ${p}`).join("\n"));
  process.exit(1);
}
console.log(`ok. v${manifest.version}, ${CHOICES.length} to choose from, two permissions, nothing sent anywhere.`);
