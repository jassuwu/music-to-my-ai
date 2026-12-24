/**
 * The popup, looked at every way someone might: light, dark, five sounds with
 * long names, by keyboard, and read out loud. Stills go to .out/stills.
 *
 *   bun bench/stills.ts
 */
import { mkdir } from "node:fs/promises";
import { browser } from "./drive";
import { answers } from "./serve";

const OUT = ".out/stills";
/** What's wrong with it. Anything in here and this ends badly. */
const wrong: string[] = [];
await mkdir(OUT, { recursive: true });
const answer = await answers(!process.env.BUILT);
const b = await browser(["--autoplay-policy=no-user-gesture-required", "--force-device-scale-factor=1"]);
try {
  const t = await b.open("http://localhost/", [1240, 1100], answer);
  const inPopup = <T>(js: string): Promise<T> => t.evaluate<T>(`(() => { const w = bench.frames.get("popup").contentWindow, document = w.document; return (${js}); })()`);
  const until = async (what: () => Promise<boolean>): Promise<void> => {
    for (let i = 0; i < 120 && !(await what()); i++) await Bun.sleep(50);
  };
  await until(() => t.evaluate("window.heard?.ready > 0 && bench.frames.has('popup')"));
  // As tall as Chrome would make it.
  await t.evaluate(`document.getElementById("popup").parentElement.style.gridTemplateRows = "760px 1fr"`);
  const media = (scheme: string, motion = "no-preference"): Promise<unknown> =>
    t.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: motion }] });
  const shot = async (name: string): Promise<void> => {
    const [x, y, width, body] = await t.evaluate<number[]>(`(() => { const f = bench.frames.get("popup"), r = f.getBoundingClientRect(); return [r.x, r.y, r.width, f.contentDocument.body.scrollHeight]; })()`);
    await t.shot(`${OUT}/${name}.png`, { x: x!, y: y!, width: width!, height: body! });
    const [need, have] = await inPopup<number[]>("[document.documentElement.scrollWidth, document.documentElement.clientWidth]");
    if (need! > have!) wrong.push(`${name} is too wide`);
    const folded = await inPopup<string>('[...document.querySelectorAll("footer button")].filter((b) => b.offsetHeight > 36).map((b) => b.textContent).join(", ")');
    if (folded) wrong.push(`${name}: folded in two: ${folded}`);
    if (body! > 600) wrong.push(`${name} is taller than chrome allows`);
    console.log(name.padEnd(14), `${width}x${body}`, need! > have! ? `TOO WIDE by ${need! - have!}` : "fits", "|", await inPopup<string>('document.getElementById("state").textContent'));
  };

  await media("light");
  await shot("light-fresh");
  void t.evaluate("void bench.play(1, 'plan', 34)");
  await Bun.sleep(5200);
  await shot("light-live");
  await media("dark");
  await shot("dark-live");
  await Bun.sleep(3500);
  await shot("dark-after");
  await media("light");
  await shot("light-after");

  /** How far apart two things are in lightness, 1 to 21, the way WCAG counts. Under 3 is hard to see. */
  const apart = (a: string, b: string): Promise<number> => inPopup(`(() => {
    const g = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    const lum = (c) => { g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0); };
    const [x, y] = [lum(${a}), lum(${b})]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); })()`);
  const style = (sel: string, prop: string): string => `w.getComputedStyle(document.querySelector("${sel}"))["${prop}"]`;
  console.log("\neasy enough to see?");
  for (const scheme of ["light", "dark"]) {
    await media(scheme);
    // Every note it could be lit by.
    const dots: number[] = [];
    for (let midi = 30; midi <= 96; midi++) {
      await inPopup(`(document.documentElement.style.setProperty("--lit", \`rgb(\${bench.noteLight(${midi}).map(bench.shown).join(" ")})\`), 0)`);
      dots.push(await apart(style(".sound input:checked", "backgroundColor"), style("body", "backgroundColor")));
    }
    await inPopup(`(document.getElementById("on").focus({ focusVisible: true }), 0)`);
    const seen: Record<string, number> = {
      "the chosen one": Math.min(...dots),
      "the ring round the switch": await apart(style("#on", "outlineColor"), '"#0b0a12"'),
      "the small print": await apart(style("#state", "color"), style("body", "backgroundColor")),
    };
    for (const [what, by] of Object.entries(seen)) {
      const least = what === "the small print" ? 4.5 : 3;
      if (by < least) wrong.push(`${scheme}: ${what} is only ${by.toFixed(1)}`);
      console.log(" ", scheme.padEnd(6), what.padEnd(26), by.toFixed(1), by < least ? `NO, wants ${least}` : "");
    }
    await shot(`${scheme}-focus-switch`);
  }

  // What the same shortcut is called on everybody else's computer, and without one.
  for (const [name, text] of [["windows", "Alt+Shift+M"], ["no-shortcut", "no shortcut yet"], ["mac", "⌥⇧M"]] as const) {
    await inPopup(`(document.getElementById("key").textContent = "${text}", 0)`);
    await shot(name);
  }

  console.log("\nread aloud:");
  const { frameTree } = await t.send("Page.getFrameTree");
  const frame = frameTree.childFrames.find((f: any) => f.frame.url.endsWith("popup.html")).frame.id;
  const { nodes } = await t.send("Accessibility.getFullAXTree", { frameId: frame });
  for (const n of nodes) {
    if (n.ignored || !["switch", "radio", "radiogroup", "group", "slider", "checkbox", "button", "status", "paragraph", "image", "Canvas"].includes(n.role?.value)) continue;
    const p = Object.fromEntries((n.properties ?? []).map((x: any) => [x.name, x.value.value]));
    console.log(" ", n.role.value.padEnd(11), JSON.stringify(n.name?.value ?? ""), n.description?.value ? `(${n.description.value})` : "", ["checked", "disabled", "live"].filter((k) => p[k] !== undefined).map((k) => `${k}=${p[k]}`).join(" "));
  }

  console.log("\nby keyboard:");
  await inPopup("(w.focus(), document.activeElement.blur(), 0)");
  const key = async (k: string, code: number): Promise<void> => {
    for (const type of ["keyDown", "keyUp"]) await t.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: code, ...(k === " " && type === "keyDown" ? { text: " " } : {}) });
    await Bun.sleep(60);
  };
  const where = (): Promise<string> => inPopup('(() => { const e = document.activeElement; return `${e.tagName.toLowerCase()} ${e.id || e.value || ""}`; })()');
  for (let i = 0; i < 9; i++) {
    await key("Tab", 9);
    console.log("  tab  ", await where());
    if ((await where()).endsWith("felt")) {
      await shot("focus-sound");
      await key("ArrowDown", 40);
      console.log("  down ", await where(), "| chosen:", await inPopup('document.querySelector("#sounds input:checked").value'));
      // The player may have gone to bed by now. It gets up for this.
      await until(() => inPopup('/again/.test(document.getElementById("state").textContent)'));
      const said = await inPopup<string>('document.getElementById("state").textContent');
      if (!/again/.test(said)) wrong.push("choosing a sound didn't play it");
      console.log("        ", said, "| open:", await t.evaluate("[...bench.host.contexts].map((c) => c.kind).join()"));
    }
  }

  await inPopup(`(() => { const s = document.getElementById("sounds"); for (const [n, a] of [["postcards from somewhere", "mallets on wood, seawater, and a very long explanation of both"], ["breath", "a harmonium that breathes when the text does"]]) { const r = s.querySelector(".sound").cloneNode(true); r.querySelector("b").textContent = n; r.querySelector("small").textContent = a; r.querySelector("input").checked = false; s.append(r); } document.getElementById("key").textContent = "Ctrl+Shift+Alt+M"; return 0; })()`);
  await shot("five-long");
  await t.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
  await shot("forced-colours");
  await media("dark", "reduce");
  await t.evaluate("bench.host.onCommand.tell('toggle')");
  await Bun.sleep(300);
  await shot("dark-off");
  for (const x of wrong) console.log("wrong:", x);
  process.exitCode = wrong.length ? 1 : 0;
} finally {
  await b.close();
}
