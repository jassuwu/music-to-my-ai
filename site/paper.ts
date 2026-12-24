/**
 * A reply, on the page, while it's still being written.
 *
 * Every piece that lands is added to the source and the whole source is read
 * again. It's a few thousand characters, five times a second, and it means half
 * a heading or half a list is never a special case. Only what changed is drawn.
 */
type Tag = "p" | "h2" | "h3" | "blockquote" | "pre" | "li";

export interface Block {
  readonly tag: Tag;
  /** For an item: which kind of list, how deep, and the number on it. */
  readonly list?: "ul" | "ol";
  readonly depth?: number;
  readonly n?: number;
  readonly lines: string[];
}

/** The start of a line that could still turn out to be something else. */
const HALF = /^\s*(?:#{1,6}\s*|[-*+]\s*|[-*_]{2,}|\d{1,3}[.)]?\s*|`{1,3}|~{1,3}|>\s*)$/;
const FENCE = /^\s*(?:```|~~~)/;
const ITEM = /^(\s*)(?:[-*+]|(\d{1,3})[.)])\s+(.*)$/;

/** `open`: more is coming, so the last line isn't all there. */
export function blocks(source: string, open = false): Block[] {
  const out: Block[] = [];
  const lines = source.split("\n");
  let code: Block | null = null;
  let gap = true;
  lines.forEach((line, i) => {
    const cut = open && i === lines.length - 1;
    if (FENCE.test(line)) {
      code = code ? null : { tag: "pre", lines: [] };
      if (code) out.push(code);
      gap = true;
      return;
    }
    if (code) {
      if (!(cut && /^\s*[`~]+$/.test(line))) code.lines.push(line);
      return;
    }
    if (cut && HALF.test(line)) return;
    if (line.trim() === "" || /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      gap = true;
      return;
    }
    const last = out[out.length - 1];
    let m = /^(#{1,6})\s+(.*)$/.exec(line);
    if (m) {
      out.push({ tag: m[1]!.length < 3 ? "h2" : "h3", lines: [m[2]!] });
      gap = true;
      return;
    }
    m = ITEM.exec(line);
    if (m) out.push({ tag: "li", list: m[2] ? "ol" : "ul", depth: Math.floor(m[1]!.length / 2), n: Number(m[2] ?? 0), lines: [m[3]!] });
    else if ((m = /^>\s?(.*)$/.exec(line))) {
      if (last?.tag === "blockquote" && !gap) last.lines.push(m[1]!);
      else out.push({ tag: "blockquote", lines: [m[1]!] });
    } else if (last && !gap) last.lines.push(line);
    else out.push({ tag: "p", lines: [line] });
    gap = false;
  });
  return out;
}

const MARKS = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^\s*][^*]*)\*|\[([^\]]+)\]\([^)\s]*\)/g;

function inline(text: string, open: boolean): Node[] {
  if (open) {
    // Close what isn't closed yet, so a bold word is bold from its first letter.
    text = text.replace(/[*`]+$/, "");
    if ((text.split("`").length - 1) % 2) text += "`";
    if ((text.split("**").length - 1) % 2) text += "**";
  }
  const out: Node[] = [];
  let from = 0;
  for (const m of text.matchAll(MARKS)) {
    if (m.index > from) out.push(document.createTextNode(text.slice(from, m.index)));
    const [, code, strong, em, link] = m;
    if (link) out.push(document.createTextNode(link));
    else {
      const el = document.createElement(code ? "code" : strong ? "strong" : "em");
      el.textContent = code ?? strong ?? em ?? "";
      out.push(el);
    }
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push(document.createTextNode(text.slice(from)));
  return out;
}

export class Paper {
  private source = "";
  private drawn: { key: string; text: string; el: HTMLElement }[] = [];

  constructor(private readonly on: HTMLElement) {}

  write(piece: string): void {
    this.source += piece;
    this.draw(true);
  }

  /** That was all of it. */
  finish(): void {
    this.draw(false);
  }

  clear(): void {
    this.source = "";
    this.drawn = [];
    this.on.replaceChildren();
  }

  private draw(open: boolean): void {
    const all = blocks(this.source, open);
    all.forEach((b, i) => {
      const key = `${b.tag} ${b.list} ${b.depth} ${b.n}`;
      const latest = open && i === all.length - 1;
      const text = b.lines.join("\n") + (latest ? "\0" : "");
      let had = this.drawn[i];
      if (had?.key === key && had.text === text) return;
      if (had?.key !== key) {
        for (const old of this.drawn.splice(i)) old.el.remove();
        had = this.drawn[i] = { key, text: "", el: this.place(b) };
      }
      had.text = text;
      if (b.tag === "pre") had.el.firstElementChild!.textContent = b.lines.join("\n");
      else had.el.replaceChildren(...inline(b.lines.join("\n"), latest));
    });
    for (const old of this.drawn.splice(all.length)) old.el.remove();
    for (const list of this.on.querySelectorAll(":scope > :is(ul, ol):empty")) list.remove();
  }

  private place(b: Block): HTMLElement {
    const el = document.createElement(b.tag);
    if (b.tag === "pre") el.append(document.createElement("code"));
    if (!b.list) {
      this.on.append(el);
      return el;
    }
    let list = this.on.lastElementChild as HTMLElement | null;
    if (list?.localName !== b.list) {
      list = document.createElement(b.list);
      this.on.append(list);
    }
    if (b.depth) el.style.marginInlineStart = `${b.depth * 1.25}rem`;
    if (b.n) (el as HTMLLIElement).value = b.n;
    list.append(el);
    return el;
  }
}
