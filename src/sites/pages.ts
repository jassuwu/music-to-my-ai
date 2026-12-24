import type { Page, State } from "./watch";
import type { Site } from "./index";

const last = (sel: string): Element | null => {
  const all = document.querySelectorAll(sel);
  return all[all.length - 1] ?? null;
};

/** claude.ai says so itself: `data-is-streaming` flips to "false" once, at the true end. */
const claude: Page = {
  guess: false,
  message() {
    const writing = last('[data-is-streaming="true"]');
    if (writing) return writing;
    return last("[data-is-streaming]") ?? last(".font-claude-response, .font-claude-message");
  },
  state(m): State {
    const flag = (m.closest("[data-is-streaming]") ?? m).getAttribute("data-is-streaming");
    return flag === "true" ? "writing" : flag === "false" ? "done" : "unknown";
  },
};

/**
 * chatgpt.com has no flag to trust. The stop button flickers and outstays the
 * reply by seconds; turn numbers change under you. What's reliable is the row
 * of buttons that appears under a finished turn.
 */
const chatgpt: Page = {
  guess: false,
  message: () => last('[data-message-author-role="assistant"]'),
  state(m): State {
    const turn = m.closest('[data-testid^="conversation-turn-"], article, section') ?? m;
    return turn.querySelector('[data-testid="copy-turn-action-button"], [data-testid="good-response-turn-action-button"]') ? "done" : "unknown";
  },
};

const MESSAGE =
  'model-response, [data-message-author-role="assistant"], [data-message-role="assistant"], [data-role="assistant"],' +
  '[class*="assistant" i], [class*="response" i], [class*="markdown" i], [class*="prose" i], article';
const STOP = 'button[aria-label*="stop" i], button[data-testid*="stop" i], [role="button"][aria-label*="stop" i]';

/** Any other chat page: the last thing on it shaped like an answer. */
function guessed(): Page {
  let sawStop = false;
  let outer: Element | null = null;
  return {
    guess: true,
    message() {
      let m = last(MESSAGE);
      // Out to the whole reply, so a new paragraph isn't a new message.
      for (let up = m?.parentElement?.closest(MESSAGE); up; up = up.parentElement?.closest(MESSAGE)) {
        if (up.querySelectorAll('[class*="user" i], [data-role="user"]').length > 0) break;
        m = up;
      }
      if (m !== outer) {
        outer = m;
        sawStop = false;
      }
      return m;
    },
    state(): State {
      const stop = document.querySelector(STOP) !== null;
      if (stop) sawStop = true;
      // A button that was there and went is a real ending. One that never was says nothing.
      return stop ? "writing" : sawStop ? "done" : "unknown";
    },
  };
}

export const pageFor = (site: Site): Page => (site.id === "claude" ? claude : site.id === "chatgpt" ? chatgpt : guessed());
