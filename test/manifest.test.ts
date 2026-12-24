import { describe, expect, test } from "bun:test";

describe("what it asks for", () => {
  const made = async (): Promise<any> => (await import("../scripts/build")).manifest();

  test("two permissions, and nine addresses spelt out in full", async () => {
    const m = await made();
    expect([...m.permissions].sort()).toEqual(["offscreen", "storage"]);
    for (const k of ["host_permissions", "optional_permissions", "optional_host_permissions"]) expect(m[k]).toBeUndefined();
    const { matches, all_frames } = m.content_scripts[0];
    expect(m.content_scripts).toHaveLength(1);
    expect(all_frames).toBeUndefined();
    expect(matches).toHaveLength(9);
    for (const at of matches) expect(at).toMatch(/^https:\/\/[a-z0-9.]+\/\*$/);
  });

  test("a web page can't reach it, or tell it's there", async () => {
    const m = await made();
    expect(m.web_accessible_resources).toBeUndefined();
    expect(m.externally_connectable).toBeUndefined();
  });

  test("the browser itself stops it from sending anything", async () => {
    const csp = (await made()).content_security_policy?.extension_pages ?? "";
    const rules = Object.fromEntries(csp.split(";").map((r: string) => [r.trim().split(" ")[0], r.trim().split(" ").slice(1).join(" ")]));
    expect(rules["default-src"]).toBe("'none'");
    for (const k of ["connect-src", "script-src", "style-src"]) expect(rules[k]).toBe("'self'");
    for (const k of ["form-action", "base-uri"]) expect(rules[k]).toBe("'none'");
  });

  test("chrome won't put it in a browser too old to draw it", async () => {
    const css = await Bun.file("src/popup/popup.css").text();
    const since = { "light-dark(": 123, "oklch(from": 131 };
    const least = Number((await made()).minimum_chrome_version);
    for (const [what, version] of Object.entries(since)) if (css.includes(what)) expect(least).toBeGreaterThanOrEqual(version);
  });

  test("the shortcut isn't one of chrome's own, which chrome would refuse to give out", async () => {
    for (const key of Object.values((await made()).commands["toggle-mute"].suggested_key)) expect(key).not.toMatch(/^(Ctrl|Command)\+Shift\+M$/);
  });

  test("the script in the page brings nothing that could play, fetch or phone", async () => {
    const [content] = (await Bun.build({ entrypoints: ["src/extension/content.ts"], target: "browser", format: "iife" })).outputs;
    const js = await content!.text();
    expect(js.length).toBeLessThan(40_000);
    for (const word of ["fetch(", "XMLHttpRequest", "WebSocket", "sendBeacon", "localStorage", "indexedDB", "document.cookie", "keydown", "keyup", "AudioContext", "innerHTML", "appendChild"]) expect(js).not.toContain(word);
  });
});
