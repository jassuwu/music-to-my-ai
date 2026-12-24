import type { ReplyEvent } from "../core/types";
import { Reader } from "../read/reader";
import type { Site } from "../sites";
import { pageFor } from "../sites/pages";
import { Watcher } from "../sites/watch";
import { Seeds } from "./seed";
import { onSettings, settings } from "./settings";
import { send, WHERE, type FromTab, type Settings } from "./wire";

/** Three quarters of an hour of reply. */
const LONG = 4000;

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
  /** A private window. Played, never remembered. */
  const keep = !chrome.extension?.inIncognitoContext;
  const tab = Math.random().toString(36).slice(2, 8);
  const clock = (): number => performance.now() / 1000;
  const front = (): boolean => document.visibilityState === "visible" && document.hasFocus();
  const seeds = new Seeds();

  let reader: Reader | null = null;
  let port: chrome.runtime.Port | null = null;
  let opening: Promise<void> | null = null;
  /** This reply so far, and how much of it the player has had. */
  let said: ReplyEvent[] = [];
  let sent = 0;
  /** No player to be had. Asked again when the next reply starts. */
  let refused = false;
  let count = 0;

  function tell(event: ReplyEvent | null): void {
    if (!event || refused) return;
    said.push(event);
    if (said.length > LONG) {
      said.splice(1, LONG / 4);
      sent = Math.max(1, sent - LONG / 4);
    }
    if (port) flush();
    else void open();
  }

  function flush(): void {
    while (port && sent < said.length) {
      const event = said[sent]!;
      if (!post({ t: "event", event, front: front(), keep })) return;
      sent++;
    }
    if (said[said.length - 1]?.type === "end") {
      said = [];
      sent = 0;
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
        said = [];
        sent = 0;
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
      // reply. The new one gets told what it missed.
      const begin = said.findLastIndex((e, i) => i < sent && e.type === "begin");
      if (begin >= 0) post({ t: "sofar", events: said.slice(begin, sent), now: clock(), front: front(), keep });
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
    said = [];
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
