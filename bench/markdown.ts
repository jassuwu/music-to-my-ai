/** Enough markdown to look like a chat page. Unfinished input is fine: that's the point. */
const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (s: string): string =>
  esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|\W)\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");

export function html(md: string): string {
  const out: string[] = [];
  const open: { tag: string; indent: number }[] = [];
  const close = (to = 0): void => {
    while (open.length > to) out.push(`</li></${open.pop()!.tag}>`);
  };
  let code = false;
  let para: string[] = [];
  const flush = (): void => {
    if (para.length) out.push(`<p>${inline(para.join(" "))}</p>`);
    para = [];
  };
  for (const line of md.split("\n")) {
    if (line.startsWith("```")) {
      flush();
      close();
      out.push(code ? "</code></pre>" : "<pre><code>");
      code = !code;
      continue;
    }
    if (code) {
      out.push(`${esc(line)}\n`);
      continue;
    }
    const h = /^(#{1,6}) (.*)/.exec(line);
    const li = /^(\s*)([-*]|\d+\.) (.*)/.exec(line);
    if (h) {
      flush();
      close();
      out.push(`<h${h[1]!.length}>${inline(h[2]!)}</h${h[1]!.length}>`);
    } else if (li) {
      flush();
      const indent = li[1]!.length;
      const tag = /\d/.test(li[2]!) ? "ol" : "ul";
      while (open.length && open[open.length - 1]!.indent > indent) out.push(`</li></${open.pop()!.tag}>`);
      if (open.length && open[open.length - 1]!.indent === indent) out.push("</li>");
      else {
        out.push(`<${tag}>`);
        open.push({ tag, indent });
      }
      out.push(`<li>${inline(li[3]!)}`);
    } else if (line.trim() === "") flush();
    else {
      close();
      para.push(line);
    }
  }
  flush();
  if (code) out.push("</code></pre>");
  close();
  return out.join("");
}

/** Make `el` look like `markup`, touching only what differs, as a framework would. */
export function morph(el: Element, markup: string): void {
  const next = document.createElement("div");
  next.innerHTML = markup;
  patch(el, next);
}
function patch(a: Node, b: Node): void {
  const old = [...a.childNodes];
  const want = [...b.childNodes];
  for (let i = 0; i < want.length; i++) {
    const o = old[i];
    const w = want[i]!;
    if (!o) a.appendChild(w);
    else if (o.nodeType === 3 && w.nodeType === 3) {
      if ((o as Text).data !== (w as Text).data) (o as Text).data = (w as Text).data;
    } else if (o.nodeType === 1 && w.nodeType === 1 && (o as Element).tagName === (w as Element).tagName) patch(o, w);
    else a.replaceChild(w, o);
  }
  for (const o of old.slice(want.length)) a.removeChild(o);
}
