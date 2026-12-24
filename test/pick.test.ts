import { expect, test } from "bun:test";
import { CHOICES } from "../src/directions";
import { front } from "../scripts/pick";

const FILE = `${import.meta.dir}/../src/directions/index.ts`;
const ids = CHOICES.map((d) => d.id);

test("picking a sound moves it to the front and loses nobody", async () => {
  const source = await Bun.file(FILE).text();
  for (const id of ids) {
    const after = front(source, id, ids);
    const list = /CHOICES[^=]*= \[([^\]]*)\]/.exec(after)![1]!.split(",").map((s) => s.trim());
    expect(list[0]).toBe(id);
    expect([...list].sort()).toEqual([...ids].sort());
  }
  expect(() => front(source, "banjo", ids)).toThrow("no sound called banjo");
});
