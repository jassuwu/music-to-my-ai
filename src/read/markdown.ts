import type { Arrival, Place } from "../core/types";

/**
 * Raw markdown in, Arrivals out, a piece at a time.
 *
 * On a website the browser has already rendered the reply and the adapter asks
 * the page where text landed. A terminal, a transcript and our own recordings
 * only have the markdown, so this works out the same answers from the text.
 */
export class Markdown {
  private block = 0;
  private place: Place = "prose";
  private level = 0;
  private ordinal = 0;
  private dots = false;
  /** Items so far at each nesting level. */
  private items: number[] = [];
  private rows = 0;
  private fenced = false;
  private atLineStart = true;
  private pending = "";
  private skipLine = false;
  private broken = true;
  /** The spaces the last piece ended in. Two and then a new line is a line of verse. */
  private trail = "";

  /** `channel` overrides what the text looks like: thinking is never a list. */
  write(at: number, text: string, channel?: "thinking" | "tool"): Arrival[] {
    const out: Arrival[] = [];
    const put = (t: string): void => {
      if (t === "") return;
      const last = out[out.length - 1];
      if (last && last.block === this.block && last.place === this.place) {
        out[out.length - 1] = { ...last, text: last.text + t };
      } else {
        out.push({ at, text: t, place: this.place, block: this.block, level: this.level, ordinal: this.ordinal, ...(this.dots ? { dots: true } : {}) });
      }
    };

    if (channel) {
      if (this.place !== channel) this.start(channel, 0, 0);
      put(text);
      this.broken = true;
      this.atLineStart = true;
      return out;
    }

    let rest = this.pending + text;
    this.pending = "";
    while (rest.length > 0) {
      if (this.atLineStart) {
        const nl = rest.indexOf("\n");
        const line = nl === -1 ? rest : rest.slice(0, nl);
        // Not enough of the line yet to know what it is.
        if (nl === -1 && /^\s*(?:#{0,6}|[-*+]|\d{0,3}[.)]?|`{0,3}|~{0,3}|>)?$/.test(line)) {
          this.pending = rest;
          return out;
        }
        if (this.fenced) {
          if (/^\s*(?:```|~~~)/.test(line)) {
            if (nl === -1) {
              this.pending = rest;
              return out;
            }
            this.fenced = false;
            this.broken = true;
            rest = rest.slice(nl + 1);
            continue;
          }
          this.atLineStart = false;
        } else {
          const used = this.open(line, nl !== -1);
          if (used === -1) {
            this.pending = rest;
            return out;
          }
          if (this.skipLine) {
            this.skipLine = false;
            if (nl === -1) {
              this.pending = "";
              return out;
            }
            rest = rest.slice(nl + 1);
            continue;
          }
          rest = rest.slice(used);
          this.atLineStart = false;
        }
        continue;
      }

      const nl = rest.indexOf("\n");
      const run = nl === -1 ? rest : rest.slice(0, nl + 1);
      rest = rest.slice(run.length);
      const verse = nl !== -1 && / {2}\n$/.test(this.trail + run);
      this.trail = nl === -1 ? / *$/.exec(this.trail + run)![0].slice(-2) : "";
      put(this.place === "code" ? run : clean(run, this.place, verse));
      if (nl !== -1) this.atLineStart = true;
    }
    return out;
  }

  /** Decide what a new line is. Returns how much of it is marker, -1 to wait. */
  private open(line: string, whole: boolean): number {
    if (line.trim() === "") {
      this.broken = true;
      this.skipLine = whole;
      return whole ? line.length : -1;
    }
    let m = /^\s*(?:```|~~~)/.exec(line);
    if (m) {
      if (!whole) return -1;
      this.fenced = true;
      this.start("code", 0, 0);
      this.skipLine = true;
      return line.length;
    }
    m = /^(#{1,6})\s+/.exec(line);
    if (m) {
      this.start("heading", m[1]!.length, 0);
      return m[0].length;
    }
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      if (!whole) return -1;
      this.broken = true;
      this.skipLine = true;
      return line.length;
    }
    m = /^(\s*)(?:([-*+])|(\d{1,3})[.)])\s+/.exec(line);
    if (m) {
      const level = 1 + Math.floor(m[1]!.length / 2);
      if (this.place !== "list") this.items = [];
      this.items.length = Math.min(this.items.length, level + 1);
      this.items[level] = m[3] ? Number(m[3]) : (this.items[level] ?? 0) + 1;
      this.start("list", level, this.items[level]!);
      this.dots = !m[3];
      return m[0].length;
    }
    if (/^\s*\|/.test(line)) {
      if (/^\s*\|[\s:|-]*$/.test(line)) {
        if (!whole) return -1;
        this.skipLine = true;
        return line.length;
      }
      this.rows = this.place === "table" ? this.rows + 1 : 1;
      this.start("table", 0, this.rows);
      return 0;
    }
    m = /^>\s?/.exec(line);
    if (m) {
      if (this.place !== "quote" || this.broken) this.start("quote", 0, 0);
      return m[0].length;
    }
    // A plain line under a paragraph carries it on; after a gap it's a new one.
    if (this.broken || this.place !== "prose") this.start("prose", 0, 0);
    return 0;
  }

  private start(place: Place, level: number, ordinal: number): void {
    this.block += 1;
    this.place = place;
    this.level = level;
    this.ordinal = ordinal;
    this.dots = false;
    this.broken = false;
  }
}

/** Markers a renderer would have eaten. */
function clean(text: string, place: Place, verse = false): string {
  let t = text.replace(/\*\*|__|`/g, "").replace(/\]\([^)]*\)/g, "").replace(/\[(?=\w)/g, "");
  if (place === "table") t = t.replace(/\s*\|\s*/g, " ");
  return t.replace(/ *\n$/, verse ? "\n" : " ");
}
