import type { Recording } from "../lab/streams";
import { SITES } from "../src/sites";
import { start } from "../src/extension/page";
import { html, morph } from "./markdown";

/**
 * A pretend chat page that writes the way the real one was seen to
 * (tracker/tickets/0006, 0017): same attributes, same flicker, same lies.
 * Runs the real content script.
 */
const params = new URLSearchParams(location.search);
const site = SITES.find((s) => s.id === params.get("site"))!;
const chat = document.getElementById("chat")!;
let turn = 0;
let halt = false;

const add = (into: Element, markup: string): Element => {
  into.insertAdjacentHTML("beforeend", markup);
  return into.lastElementChild!;
};
const until = (at: number, t0: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, (t0 + at) * 1000 - performance.now())));
const stopButton = (): Element => {
  const b = add(document.body, '<button class="stop" data-testid="stop-button" aria-label="Stop generating">stop</button>');
  b.addEventListener("click", () => (halt = true));
  return b;
};

/** Some history first, so there's something to wrongly play. */
const old = "This was already here when you opened the page. It should make no sound at all.";
function skeleton(id: number, done: boolean): { message: Element; wrap: Element } {
  if (site.id === "claude") {
    const wrap = add(chat, `<div class="turn"><div data-is-streaming="${!done}" class="font-claude-response"></div></div>`);
    return { wrap, message: wrap.firstElementChild! };
  }
  if (site.id === "chatgpt") {
    const wrap = add(chat, `<article data-testid="conversation-turn-${id}"><div data-message-author-role="assistant"></div></article>`);
    return { wrap, message: wrap.firstElementChild! };
  }
  const wrap = add(chat, '<div class="turn"><div class="markdown response"></div></div>');
  return { wrap, message: wrap.firstElementChild! };
}
const actions = (wrap: Element): Element =>
  add(wrap, `<div class="actions"><button data-testid="copy-turn-action-button" aria-label="Copy">copy</button><button>retry</button></div>`);

{
  const { message, wrap } = skeleton(turn++, true);
  message.innerHTML = html(old);
  actions(wrap);
}

/** A list of old chats that won't sit still. */
const nav = add(document.body, "<nav></nav>");
setInterval(() => (nav.innerHTML = `<a>an old chat, ${new Date().getSeconds()} s ago</a>`), 700);

/** When each piece touched the page, on everyone's clock. */
const landed: number[] = [];

async function play(rec: Recording): Promise<{ pieces: number; seconds: number }> {
  halt = false;
  add(chat, `<div class="you">${rec.title}</div>`);
  const stop = stopButton();
  await until(0.7, performance.now() / 1000);
  const { message: first, wrap } = skeleton(turn++, false);
  let message = first;
  let thinking = "";
  let text = "";
  let thought: Element | null = null;
  let body = site.id === "claude" ? add(message, "<div></div>") : message;
  const t0 = performance.now() / 1000;
  let n = 0;
  for (const p of rec.pieces) {
    await until(p.at, t0);
    if (halt) break;
    n++;
    landed.push(performance.timeOrigin + performance.now());
    if (thought && p.channel !== "thinking" && !thought.hasAttribute("data-shut")) {
      // It folds itself away when the answer starts.
      thought.setAttribute("data-shut", "");
      thought.innerHTML = "<span>Thought for a while</span>";
    }
    if (site.id === "chatgpt" && n === 3) {
      // The message they put up first was a stand-in. Here's the real one.
      const real = message.cloneNode(true) as Element;
      message.replaceWith(real);
      message = body = real;
    }
    if (site.id === "chatgpt" && n % 11 === 0) wrap.setAttribute("data-testid", `conversation-turn-${turn + (n % 2)}`);
    if (p.channel === "thinking") {
      thinking += p.text;
      thought ??= (body.insertAdjacentHTML("beforebegin", '<div class="thinking" data-testid="thinking-block"></div>'), body.previousElementSibling);
      if (thought) morph(thought, html(thinking));
    } else {
      text += p.text;
      // chatgpt's framework puts new nodes back; claude's grows the old ones.
      if (site.id === "chatgpt" && n % 3 === 0) body.innerHTML = html(text);
      else morph(body, html(text));
    }
    if (site.id === "chatgpt" && n % 17 === 0) stop.toggleAttribute("hidden");
    window.scrollTo(0, document.body.scrollHeight);
  }
  if (rec.end.how === "lost") {
    location.reload();
    return { pieces: n, seconds: 0 };
  }
  if (site.id === "claude") message.setAttribute("data-is-streaming", "false");
  await until(site.id === "chatgpt" ? 0.6 : 0.1, performance.now() / 1000);
  actions(wrap);
  // It outstays the reply by a couple of seconds. It really does.
  setTimeout(() => stop.remove(), site.id === "chatgpt" ? 2500 : 0);
  return { pieces: n, seconds: performance.now() / 1000 - t0 };
}
Object.assign(window, { landed, play, stop: () => document.querySelector<HTMLButtonElement>(".stop")?.click() });
start(site);
