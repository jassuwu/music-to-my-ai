import type { Place } from "../core/types";

/** Never the reply: buttons, menus, anything you type into, the page's furniture. */
export const CONTROL =
  'button, [role="button"], [role="menu"], [role="toolbar"], [role="tooltip"], [role="status"], [data-testid*="action"],' +
  'textarea, input, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], nav, aside, header, footer, style, script, svg, .sr-only';

/** Said in full, so a chat called "stop smoking in thirty days" isn't one. */
const STOP = /^\P{L}*((click|tap|press) to )?stop(\s+(the|this|model|current|deep))?(\s+(generat|respon|answer|stream|research|think|reason|writ|output|messag|request|search|task|agent|run)\p{L}*){0,2}\P{L}*$/iu;
/** German and dutch put it last, swedish bends it. */
const STOPPEN = /\bstoppen\P{L}*$|^\P{L}*stoppa\b/iu;
/** A recording, a voice, a camera. */
const OTHER = /aufnahme|aufzeich|vorles|wiedergabe|video|[ck]amera|mi[ck]ro|trans[ck]ri|di[ck]t|freigabe|opname|voorlezen|inspelning|uppläsning/i;

/** Stop. Not the menu of a chat called "how to stop snoring", and not the button that stops it reading aloud. */
export function isStop(b: Element): boolean {
  if (b.closest("nav, aside")) return false;
  if (b.getAttribute("data-testid") === "stop-button") return true;
  const says = b.getAttribute("aria-label") ?? "";
  return STOP.test(says) || (STOPPEN.test(says) && !OTHER.test(says));
}

const THINKING =
  '[data-testid*="thinking" i], [class*="thinking" i], [class*="reasoning" i], [class*="thought" i], [data-thinking], model-thoughts';
const TOOL = '[data-testid*="tool" i], [class*="tool-use" i], [class*="tool-call" i], [class*="tool-result" i]';
const CODE = "pre, code-block, .code-block";
const BLOCK = "p, h1, h2, h3, h4, h5, h6, li, tr, blockquote, dt, dd, figcaption";

export interface Where {
  readonly place: Place;
  readonly block: Element;
  readonly level: number;
  readonly ordinal: number;
}

/** What kind of text this element holds, from the page's own structure. */
export function whereIs(el: Element, root: Element): Where {
  const inside = (sel: string): Element | null => {
    const hit = el.closest(sel);
    return hit && root.contains(hit) ? hit : null;
  };
  const code = inside(CODE);
  const thinking = inside(THINKING);
  if (thinking) return { place: "thinking", block: inside(BLOCK) ?? thinking, level: 0, ordinal: 0 };
  const tool = inside(TOOL);
  if (tool) return { place: "tool", block: tool, level: 0, ordinal: 0 };
  if (code) return { place: "code", block: code, level: 0, ordinal: 0 };

  // A row is a row, whatever they put in its cells.
  const row = inside("tr");
  if (row) return { place: "table", block: row, level: 0, ordinal: rowOf(row, root) };
  const block = inside(BLOCK);
  if (!block) return { place: "prose", block: root, level: 0, ordinal: 0 };
  const tag = block.tagName;
  if (/^H[1-6]$/.test(tag)) return { place: "heading", block, level: Number(tag[1]), ordinal: 0 };

  // A paragraph inside an item is the item.
  const item = tag === "LI" ? block : inside("li");
  if (item) {
    let level = 0;
    for (let up: Element | null = item; up && up !== root; up = up.parentElement) {
      if (up.tagName === "UL" || up.tagName === "OL") level++;
    }
    const start = Number(item.parentElement?.getAttribute("start") ?? 1) || 1;
    return { place: "list", block: item, level: Math.max(1, level), ordinal: place(item, "LI") + start - 1 };
  }
  const quote = inside("blockquote");
  if (quote) return { place: "quote", block, level: 0, ordinal: 0 };
  return { place: "prose", block, level: 0, ordinal: 0 };
}

/** Counted from the top of the table: the head is row one, as it is in the text. */
function rowOf(row: Element, root: Element): number {
  const table = row.closest("table");
  if (!table || !root.contains(table)) return place(row, "TR");
  return Array.prototype.indexOf.call(table.querySelectorAll("tr"), row) + 1;
}

function place(el: Element, tag: string): number {
  let n = 1;
  for (let e = el.previousElementSibling; e; e = e.previousElementSibling) if (e.tagName === tag) n++;
  return n;
}
