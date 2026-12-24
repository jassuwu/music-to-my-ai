import type { Begin, ReplyEvent } from "../core/types";
import { Reader } from "../read/reader";
import type { Site } from "../sites";
import { pageFor } from "../sites/pages";
import { Watcher } from "../sites/watch";
import { Seeds } from "./seed";
import { onSettings, settings } from "./settings";
import { send, WHERE, type FromTab, type Settings } from "./wire";

/** The most that waits for a player. A minute or two of reply. */
const WAITING = 400;

/**
 * Runs in a chat page. Reads the reply as it lands and tells the player how
 * long each piece was, how it ended and what kind of thing it is. The text goes
 * into `Reader` and doesn't come out: a stroke has no words in it.
 *
 * Draws nothing, changes nothing, asks the page for nothing. Switched off, or
 * told to leave this site alone, it doesn't look at the page at all.
 */
export function start(site: Site): void {
  const from = site.id;
  /** A private window. Played, and not counted. */
  const keep = !chrome.extension?.inIncognitoContext;
  const tab = Math.random().toString(36).slice(2, 8);
  const clock = (): number => performance.now() / 1000;
  const front = (): boolean => document.visibilityState === "visible" && document.hasFocus();
  const seeds = new Seeds();

  let reader: Reader | null = null;
  let port: chrome.runtime.Port | null = null;
  let opening: Promise<void> | null = null;
  /** What the player hasn't had yet. */
  let waiting: ReplyEvent[] = [];
  /** How this reply began. */
  let begun: Begin | null = null;
  /** No player to be had. Asked again when the next reply starts. */
  let refused = false;
  let count = 0;

  function tell(event: ReplyEvent | null): void {
    if (!event || refused) return;
    if (event.type === "begin") begun = event;
    waiting.push(event);
    if (waiting.length > WAITING) waiting.splice(1, WAITING / 4);
    if (port) flush();
    else void open();
  }

  function flush(): void {
    for (let event = waiting[0]; event; event = waiting[0]) {
      if (!post({ t: "event", event, front: front(), keep })) return;
      waiting.shift();
      if (event.type === "end" && event.stream === begun?.stream) begun = null;
    }
  }

  function post(m: FromTab): boolean {
    try {
      port?.postMessage(m);
      return port !== null;
    } catch {
      port = null;
      return false;
    }
  }

  /** Have a player on the other end. Quick when there already is one. */
  function open(): Promise<void> {
    if (port) return Promise.resolve();
    opening ??= (async () => {
      if ((await send<boolean>({ to: "background", t: "wake" })) !== true) {
        refused = true;
        waiting = [];
        return;
      }
      const p = chrome.runtime.connect({ name: "reply" });
      p.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (port === p) port = null;
      });
      p.onMessage.addListener(() => watcher.nudge());
      port = p;
      // Chrome closes a player that's been quiet for half a minute, reply or no
      // reply. The new one gets told how this one began.
      if (begun && !waiting.includes(begun)) waiting.unshift(begun);
      flush();
    })()
      .catch(alone)
      .finally(() => {
        opening = null;
      });
    return opening;
  }

  /** The extension was updated or removed while this page stayed open. */
  function alone(): void {
    if (chrome.runtime?.id) return;
    refused = true;
    waiting = [];
    unwatch?.();
    unwatch = null;
  }

  const watcher = new Watcher(
    pageFor(site),
    {
      soon: () => void open(),
      begin: (at) => {
        refused = false;
        reader = new Reader(`${tab}-${count++}`, from, seeds.begin(location.pathname));
        tell(reader.begin(at));
      },
      arrive: (a) => {
        const stroke = reader?.read(a);
        // The reader hashes the text for this, which is fine in a lab. A hash of
        // one word can be looked up, so what leaves here is a roll of the dice.
        if (stroke) tell({ ...stroke, grain: Math.random() });
      },
      end: (at, how) => {
        tell(reader?.end(at, how) ?? null);
        reader = null;
        if (how !== "lost") seeds.finished(location.pathname);
      },
    },
    clock,
  );

  let unwatch: (() => void) | null = null;
  const follow = (s: Settings): void => {
    const wanted = s.on && !s.skip.includes(from);
    if (wanted && !unwatch) unwatch = watcher.start();
    else if (!wanted && unwatch) {
      unwatch();
      unwatch = null;
    }
  };
  onSettings(follow);
  settings().then(follow, () => {});

  chrome.runtime.onMessage.addListener((m: unknown, _, reply) => {
    if (m === WHERE) reply(from);
  });

  const look = (): void => {
    if (reader) post({ t: "look", front: front() });
  };
  document.addEventListener("visibilitychange", look);
  window.addEventListener("focus", look);
  window.addEventListener("blur", look);
}
