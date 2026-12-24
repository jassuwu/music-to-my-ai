/**
 * A folder as a zip. There's a `zip` on most machines and not on all of them,
 * and the one on a Mac slips its own files in. Same folder, same bytes.
 */
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { Glob } from "bun";

/** 1 January 1980, midnight: the beginning of time, for a zip. */
const DATE = 33;

export async function zip(dir: string): Promise<Uint8Array> {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  const names = [...new Glob("**/*").scanSync({ cwd: dir })].filter((n) => !n.includes(".DS_Store")).sort();
  for (const name of names) {
    const raw = Buffer.from(await Bun.file(join(dir, name)).arrayBuffer());
    const small = deflateRawSync(raw, { level: 9 });
    // Sound is squashed already. Squashing it again makes it bigger.
    const [how, body] = small.length < raw.length ? [8, small] : [0, raw];
    const path = Buffer.from(name.replaceAll("\\", "/"));
    // The part that's the same in front of the file and in the index at the end.
    const about = Buffer.alloc(26);
    about.writeUInt16LE(20, 0); // version needed
    about.writeUInt16LE(0x800, 2); // names are utf-8
    about.writeUInt16LE(how, 4);
    about.writeUInt16LE(DATE, 8);
    about.writeUInt32LE(crc32(raw), 10);
    about.writeUInt32LE(body.length, 14);
    about.writeUInt32LE(raw.length, 18);
    about.writeUInt16LE(path.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(0o100644 * 0x10000, 6); // a file anyone can read
    tail.writeUInt32LE(at, 10);
    index.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 3]), about, tail, path);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), about, path, body);
    at += 4 + about.length + path.length + body.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}
