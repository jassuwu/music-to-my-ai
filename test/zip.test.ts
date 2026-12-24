import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { zip } from "../scripts/zip";

const dir = mkdtempSync(join(tmpdir(), "zip-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("a folder goes in and the same folder comes out", async () => {
  mkdirSync(join(dir, "packs", "felt"), { recursive: true });
  const files: Record<string, Buffer> = {
    "manifest.json": Buffer.from('{"a":1}'.repeat(200)),
    "packs/felt/été.ogg": Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * i * 7919) & 255)),
    "empty": Buffer.alloc(0),
  };
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  writeFileSync(join(dir, ".DS_Store"), "mac");
  const z = Buffer.from(await zip(dir));
  expect(Buffer.from(await zip(dir)).equals(z)).toBe(true);

  // Read from the index at the end, as an unzipper does.
  const end = z.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  let at = z.readUInt32LE(end + 16);
  const out: Record<string, Buffer> = {};
  for (let n = z.readUInt16LE(end + 10); n > 0; n--) {
    expect(z.readUInt32LE(at)).toBe(0x02014b50);
    const [how, small, long] = [z.readUInt16LE(at + 10), z.readUInt32LE(at + 20), z.readUInt16LE(at + 28)];
    const name = z.toString("utf8", at + 46, at + 46 + long);
    const from = z.readUInt32LE(at + 42);
    const start = from + 30 + z.readUInt16LE(from + 26);
    const body = z.subarray(start, start + small);
    out[name] = how === 8 ? inflateRawSync(body) : body;
    at += 46 + long;
  }
  expect(at).toBe(end);
  expect(Object.keys(out).sort()).toEqual(Object.keys(files).sort());
  for (const [name, body] of Object.entries(files)) expect(out[name]!.equals(body)).toBe(true);
});
