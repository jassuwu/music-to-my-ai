import type { ReplyEvent } from "../core/types";
import { Reader } from "../read/reader";
import type { Site } from "../sites";
import { pageFor } from "../sites/pages";
import { Watcher } from "../sites/watch";
import { send, WHERE, type FromTab } from "./wire";

/**
 * Runs in a chat page. Reads the reply as it lands and tells the player how
 * long each piece was, how it ended and what kind of thing it is. The text goes
 * into `Reader` and doesn't come out: a stroke has no words in it.
 *
 * Draws nothing, changes nothing, asks the page for nothing.
 */
export function start(site: Site): void {
  const from = site.id;
  let reader: Reader | null = null;
  let port: chrome.runtime.Port | null = null;
  let opening: Promise<void> | null = null;
  let owed: FromTab[] = [];
  /** Told no: it's switched off. Asked again when the next reply starts. */
  let refused = false;
  let count = 0;
  const tab = Math.random().toString(36).slice(2, 8);
  const clock = (): number => performance.now() / 1000;
  const front = (): boolean => document.visibilityState === "visible" && document.hasFocus();

  const say = (m: FromTab): void => {
    if (!port) {
      if (refused) return;
      owed.push(m);
      // A player that never came. Don't hoard a whole reply.
      if (owed.length > 400) owed = owed.slice(-50);
      void open();
      return;
    }
    try {
      port.postMessage(m);
    } catch {
      port = null;
    }
  };

  /** Have a player on the other end. Quick when there already is one. */
  function open(): Promise<void> {
    if (port) return Promise.resolve();
    opening ??= (async () => {
      const up = await send<boolean>({ to: "background", t: "wake" });
      refused = !up;
      if (refused) {
        owed = [];
        return;
      }
      const p = chrome.runtime.connect({ name: "reply" });
      p.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (port === p) port = null;
      });
      p.onMessage.addListener(() => watcher.nudge());
      port = p;
      for (const m of owed) p.postMessage(m);
      owed = [];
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
    stop();
  }

  const tell = (event: ReplyEvent | null): void => {
    if (event) say({ t: "event", event, front: front() });
  };

  const watcher = new Watcher(
    pageFor(site),
    {
      soon: () => void open(),
      begin: (at) => {
        refused = false;
        reader = new Reader(`${tab}-${count++}`, from, seedOf(location.pathname));
        tell(reader.begin(at));
      },
      arrive: (a) => tell(reader?.read(a) ?? null),
      end: (at, how) => {
        tell(reader?.end(at, how) ?? null);
        reader = null;
      },
    },
    clock,
  );
  const stop = watcher.start();
  // Switched on in the middle of a reply: join in.
  chrome.storage.onChanged.addListener(() => {
    refused = false;
  });

  chrome.runtime.onMessage.addListener((m: unknown, _, reply) => {
    if (m === WHERE) reply(from);
  });

  const look = (): void => {
    if (reader) say({ t: "look", front: front() });
  };
  document.addEventListener("visibilitychange", look);
  window.addEventListener("focus", look);
  window.addEventListener("blur", look);
}

/** Same conversation, same key. The address stays here; only a number leaves. */
function seedOf(path: string): number {
  let h = 2166136261;
  for (let i = 0; i < path.length; i++) h = Math.imul(h ^ path.charCodeAt(i), 16777619);
  return (h ^ (h >>> 13)) >>> 0;
}
