import { expect, test } from "bun:test";
import { link, opened } from "../../site/link";

/** The front page's own analytics lines, run. What Vercel's script gets to send is whatever this gives back. */
async function sends(url: string): Promise<any> {
  const html = await Bun.file("site/index.html").text();
  const js = /<script>\s*([\s\S]*?window\.va[\s\S]*?)<\/script>/.exec(html)![1]!;
  const w: any = {};
  new Function("window", js.replace(/\bva\(/g, "window.va("))(w);
  return [...w.vaq[0]][1]({ type: "pageview", url });
}
test("a link's words aren't counted with the visit, even when the link is broken and stays in the address", async () => {
  const good = link([{ at: 0, text: "something private" }]);
  const cut = good.slice(0, -3);
  expect(opened(good)).not.toBeNull();
  expect(opened(cut)).toBeNull();
  for (const hash of [good, cut]) expect(await sends(`https://site.example/${hash}`)).toEqual({ type: "pageview", url: "https://site.example/" });
});
test("the policy says everything the front page counts", async () => {
  const [page, policy] = await Promise.all(["index", "privacy"].map((f) => Bun.file(`site/${f}.html`).text()));
  expect(page).toContain("name: 'download'");
  expect(policy).toMatch(/download/);
});
