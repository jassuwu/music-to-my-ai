import type { Page, State } from "./watch";
import type { Site } from "./index";
import { CONTROL } from "./place";

const all = (sel: string): Element[] => [...document.querySelectorAll(sel)];

/** The button that stops it. While it's there, it's writing. */
const STOP = '[data-testid="stop-button"], button[aria-label*="stop" i], [role="button"][aria-label*="stop" i]';
const busy = (): boolean => document.querySelector(STOP) !== null;
const stoppable = (): State => (busy() ? "writing" : "unknown");

/** claude.ai says so itself: `data-is-streaming` flips to "false" once, at the true end. */
const claude: Page = {
  sure: true,
  busy,
  replies() {
    const flagged = all("[data-is-streaming]");
    // An artifact's own page looks like a reply and comes after it.
    return flagged.length > 0 ? flagged : all(".font-claude-response:not(#markdown-artifact), .font-claude-message");
  },
  state(reply): State {
    const flag = reply.getAttribute("data-is-streaming");
    return flag === "true" ? "writing" : flag === "false" ? "done" : stoppable();
  },
};

/**
 * chatgpt.com has no flag to trust. The stop button blinks and outstays the
 * reply by seconds; turn numbers change under you; a turn that uses tools is
 * several messages, and the first of them is swapped for another when the real
 * one arrives. What holds still is the turn itself, and what ends it is the row
 * of buttons that appears underneath.
 */
const TURN = '[data-testid^="conversation-turn-"]';
const FINISHED = '[data-testid="copy-turn-action-button"], [data-testid="good-response-turn-action-button"]';
const chatgpt: Page = {
  sure: true,
  busy,
  replies: () => [...new Set(all('[data-message-author-role="assistant"]').map((m) => m.closest(TURN) ?? m))],
  state: (turn) => (turn.querySelector(FINISHED) ? "done" : stoppable()),
};

const MESSAGE =
  'model-response, [data-message-author-role="assistant"], [data-message-role="assistant"], [data-role="assistant"],' +
  '[class*="assistant" i], [class*="response" i], [class*="markdown" i], [class*="prose" i], article';
const YOURS = '[class*="user" i], [data-role="user"]';

/** Any other chat page: the last thing on it shaped like an answer. */
const guessed: Page = {
  sure: false,
  busy,
  replies() {
    const shapes = document.querySelectorAll(MESSAGE);
    let i = shapes.length - 1;
    // The box you type in comes last, and on grok and mistral it's a "ProseMirror".
    while (i >= 0 && shapes[i]!.closest(CONTROL)) i--;
    let m = shapes[i];
    if (!m) return [];
    // Out to the whole reply, so a new paragraph isn't a new message.
    for (let up = m.parentElement?.closest(MESSAGE); up; up = up.parentElement?.closest(MESSAGE)) {
      if (up.querySelector(YOURS)) break;
      m = up;
    }
    return [m];
  },
  state: stoppable,
};

export const pageFor = (site: Site): Page => (site.id === "claude" ? claude : site.id === "chatgpt" ? chatgpt : guessed);
