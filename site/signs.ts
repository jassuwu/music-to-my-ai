import type { Recording } from "../lab/replay";
import { unfold } from "../lab/replay";
import { AT_HAND, type Note } from "../src/core/types";
import { direction } from "../src/directions";
import { noteLight, type Rgb } from "../src/look/colour";
import { score } from "../src/stage/perform";
import type { Show } from "./show";
import type { Sign } from "./writing";

/**
 * The words further down the page, in the same glass as the ones at the top.
 * They stay ordinary text underneath, for whoever reads the page and not the
 * light, and for a browser that wants its own colours.
 *
 * One you can press wears its own music: each letter has the colour of the note
 * that was playing that far through. Press it and they go, and come back as
 * they're played.
 */
export class Signs {
  /** By letter, for each thing it can say. */
  private readonly worn = new Map<string, (Rgb | null)[]>();
  private readonly all: HTMLElement[];

  constructor(
    private readonly show: Show,
    replies: ReadonlyMap<string, Recording>,
  ) {
    this.all = [...document.querySelectorAll<HTMLElement>("main h2, .hear b")];
    if (matchMedia("(forced-colors: active)").matches) return;
    document.body.classList.add("glassed");
    new ResizeObserver(() => this.lay()).observe(document.querySelector("main")!);
    addEventListener("resize", () => this.lay());
    // One at a time, when there's nothing better to do. Working out the notes takes a moment.
    const waiting = this.all.filter((el) => says(el));
    for (const el of waiting) el.closest("button")!.addEventListener("pointerenter", () => this.glow(says(el)!));
    const next = (): void => {
      const el = waiting.shift();
      const rec = el && replies.get(says(el)!);
      if (!el || !rec) return;
      const { events } = unfold(rec, 0, rec.id, 1);
      const notes = score(direction(show.sound), events, 1, () => ({ ...AT_HAND, hour: new Date().getHours() })).filter((g): g is Note => g.type === "note" && g.role !== "bass");
      const ends = events[events.length - 1]!.at;
      const letters = blank(el);
      for (const n of notes) wear(letters, n.at / ends, noteLight(n.midi));
      this.worn.set(says(el)!, letters);
      this.lay();
      setTimeout(next, 30);
    };
    setTimeout(next, 300);
    this.lay();
  }

  /** It's about to be played. */
  clear(id: string): void {
    const el = this.all.find((x) => says(x) === id);
    if (!el || !this.worn.has(id)) return;
    this.worn.set(id, blank(el));
    this.lay();
  }

  /** `k`: how far through it is, 0-1. */
  note(id: string, n: Note, k: number): void {
    const letters = this.worn.get(id);
    if (!letters || n.role === "bass") return;
    wear(letters, k, noteLight(n.midi));
    this.show.writing.draw();
  }

  /** You're pointing at it. A little of its own light, so you know it's something to press. */
  private glow(id: string): void {
    const letters = this.worn.get(id);
    for (const k of [0.12, 0.5, 0.88]) {
      const at = this.spot(id, k);
      const c = letters?.[Math.floor(k * letters.length)];
      if (at && c) this.show.glass.light(at[0], at[1], [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7], 30, [0, -40]);
    }
  }

  /** Where one is on the screen now, `k` of the way along it. */
  spot(id: string, k: number): readonly [number, number] | null {
    const r = this.all.find((x) => says(x) === id)?.getBoundingClientRect();
    return r ? [r.left + this.width(id) * k, r.top + r.height * 0.52] : null;
  }
  private width(id: string): number {
    return this.show.writing.signs.filter((s) => s.id === id).reduce((w, s) => w + s.wide, 0);
  }

  /** Find out where the page has put them. A word at a time, since a line can break. */
  private lay(): void {
    const { pen } = this.show.glass;
    const signs: Sign[] = [];
    for (const el of this.all) {
      const text = el.firstChild as Text;
      const { fontSize } = getComputedStyle(el);
      const size = parseFloat(fontSize);
      pen.font = `800 ${size}px rounded, ui-rounded, system-ui`;
      const rise = pen.measureText("x").fontBoundingBoxAscent;
      const id = says(el) ?? "";
      const letters = this.worn.get(id);
      for (const m of text.data.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, m.index);
        range.setEnd(text, m.index + m[0].length);
        const r = range.getBoundingClientRect();
        signs.push({ id, text: m[0], x: r.left, y: r.top + scrollY + rise, wide: r.width, size, colours: letters ? () => letters.slice(m.index, m.index + m[0].length) : null });
      }
    }
    this.show.writing.signs = signs;
    this.show.writing.draw();
  }
}

const says = (el: HTMLElement): string | null => el.closest<HTMLElement>("[data-say]")?.dataset.say ?? null;
const blank = (el: HTMLElement): (Rgb | null)[] => Array<Rgb | null>(el.textContent!.length).fill(null);

/** This far through it's this colour, and so is anything before that never got one. */
function wear(letters: (Rgb | null)[], k: number, c: Rgb): void {
  const i = Math.min(letters.length - 1, Math.max(0, Math.floor(k * letters.length)));
  letters[i] = c;
  for (let j = i - 1; j >= 0 && !letters[j]; j--) letters[j] = c;
}
