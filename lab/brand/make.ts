/**
 * Four brands to choose from, drawn as shapes so nothing loads a font. The
 * letters are outlines of Baskervville (OFL), jass.gg's own, except
 * orchestrion's, which are holes.
 */
const D = import.meta.dir; const J = async (f: string): Promise<any> => Bun.file(`${D}/${f}.json`).json();
export const LIME = "#d4fd80", DARK = "#0a0a0a";
const p = (d: string, c = "currentColor") => `<path fill="${c}" d="${d}"/>`;
/** A slanted notehead. */
const head = (x: number, y: number, r: number, c: string, flat = 0.7, turn = -22) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${(r * flat).toFixed(2)}" transform="rotate(${turn} ${x} ${y})" fill="${c}"/>`;
const tile = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="${LIME}"/>${inner}</svg>`;
export interface Brand { id: string; name: string; from: string; word: string; box: [number, number, number, number]; rest: string; open: string; mark: string }

/* 1. the i is a note: its dot's the head, and its stem's the cursor */
const ai = await J("ai");
const iNote = (x: number, c: string) => `<rect x="${x}" y="-436" width="84" height="439" fill="${c}"/>${head(x + 50, -590, 92, c, 0.7)}`;
const aiWord = ai.glyphs.map((g: any) => (g.ch === "i" ? iNote(g.l + 80, LIME) : p(g.d))).join("");
/* 2. two t's with a beam */
const tu = await J("tutti");
const [t1, u, t3, t4, i5] = tu.glyphs; const stem = (g: any) => g.d.split(/(?=M)/)[0];
const beam = `<path fill="${LIME}" d="M${t3.l + 34} -372L${t4.r + 22} -420L${t4.r + 48} -506L${t3.l + 60} -458Z"/>`;
const tuttiWord = [t1, u].map((g: any) => p(g.d)).join("") + p(stem(t3)) + p(stem(t4)) + p(i5.d) + beam;
/* 3. a punched roll */
const F: Record<string, string[]> = {
  o: ["", "", ".##.", "#..#", "#..#", "#..#", ".##."], r: ["", "", "#.##", "##..", "#...", "#...", "#..."], c: ["", "", ".###", "#...", "#...", "#...", ".###"],
  h: ["#...", "#...", "###.", "#..#", "#..#", "#..#", "#..#"], e: ["", "", ".##.", "#..#", "####", "#...", ".###"], s: ["", "", ".###", "#...", ".##.", "...#", "###."],
  t: ["", ".#.", "###", ".#.", ".#.", ".#.", ".##"], i: ["#", "", "#", "#", "#", "#", "#"], n: ["", "", "###.", "#..#", "#..#", "#..#", "#..#"],
};
let ox = 0; let holes = "";
[..."orchestrion"].forEach((ch, k) => { const g = F[ch]!; const w = Math.max(...g.map((r) => r.length));
  g.forEach((r, y) => { for (const m of r.matchAll(/#+/g)) holes += `<rect x="${ox + m.index! * 100 + 9}" y="${y * 100 + 14}" width="${m[0].length * 100 - 18}" height="72" rx="36" fill="${k % 11 === 0 || k === 9 ? LIME : "currentColor"}"/>`; }); ox += w * 100 + 90; });
/* 4. a ghost note is written in brackets */
const gh = await J("ghost"); const G = gh.glyphs; const ghostWord = G.map((g: any) => (g.ch === "o" ? head((g.l + g.r) / 2, -222, 226, LIME, 0.8) : p(g.d))).join("");

const slots = (rows: [number, number][][], h: number, r: number) => rows.map((row, y) => row.map(([a, b]) => `<rect x="${a}" y="${2.6 + y * 2.35}" width="${b - a}" height="${h}" rx="${r}" fill="${DARK}"/>`).join("")).join("");
const ROLL: [number, number][][] = [[[2.5, 7.3], [8.7, 13.5]], [[2.5, 4.5], [5.9, 11.6]], [[2.5, 8.9], [10.3, 12.4]], [[2.5, 5.6], [7, 13.5]], [[2.5, 7.9]]];
const tt = (w: number) => `<path fill="none" stroke="${DARK}" stroke-width="${w}" d="M6.1 2.2L4.1 10.6Q3.5 13.3 5.6 13.2Q6.7 13.1 7.5 11.9M11.1 2.2L9.1 10.6Q8.5 13.3 10.6 13.2Q11.7 13.1 12.5 11.9"/><path fill="${DARK}" d="M2.3 6.9L13.4 5.5L13.9 3.6L2.8 5Z" transform="translate(0 .7)"/>`;
export const BRANDS: Brand[] = [
  { id: "ai", name: "music to my ai", from: "same name. the i is a note, and its stem is the typing cursor", word: aiWord, box: [0, -720, 6420, 1030], rest: "100%", open: "13rem", mark: tile(`<rect x="8.6" y="2" width="2.4" height="9.6" fill="${DARK}"/>${head(7.6, 11.4, 3.5, DARK, 0.72)}`) },
  { id: "tutti", name: "tutti", from: "what the score says when everybody plays. the two t's are a pair of notes", word: tuttiWord, box: [30, -700, 1740, 800], rest: "19rem", open: "5.6rem", mark: tile(tt(1.7)) },
  { id: "orchestrion", name: "orchestrion", from: "a machine from the 1800s that plays itself like a whole orchestra, from a punched paper roll", word: holes, box: [0, 0, ox - 90, 790], rest: "100%", open: "11rem", mark: tile(slots(ROLL, 1.5, 0.75)) },
  { id: "ghost-note", name: "ghost note", from: "a real kind of note, played so soft you feel it more than you hear it. it's written in brackets", word: ghostWord, box: [0, -740, 4610, 1060], rest: "32rem", open: "9.5rem", mark: tile(`<path fill="none" stroke="${DARK}" stroke-width="1.35" d="M3.7 7.1Q1 10.6 3.7 14.1M12.3 7.1Q15 10.6 12.3 14.1"/><rect x="9.3" y="1.6" width="1.5" height="8.8" fill="${DARK}"/>${head(8, 10.7, 2.85, DARK, 0.76)}`) },
];
export const word = (b: Brand, attrs = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.box.join(" ")}" ${attrs}>${b.word}</svg>`;
