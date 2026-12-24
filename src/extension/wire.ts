import type { ReplyEvent } from "../core/types";
import type { Tally } from "../stage/house";
import type { Noise } from "../stage/manners";

/**
 * Who says what to whom.
 *
 *   content     one per chat tab. Reads the page. Sends strokes, never text.
 *   player      one hidden page. Makes all the sound, for every tab.
 *   background  asleep almost always. Opens the player, watches for calls.
 *   popup       only while it's open.
 *
 * Tabs talk to the player down a port of their own, so a reply never waits
 * for the background to wake up.
 */
export interface Settings {
  /** Not muted. */
  readonly on: boolean;
  /** 0-1, as the slider shows it. */
  readonly volume: number;
  /** A direction id. One that's gone means the first. See sound.ts. */
  readonly sound: string;
  /** Play even when another tab is making sound. */
  readonly over: boolean;
  /** Site ids it stays out of. */
  readonly skip: readonly string[];
}

export const SETTINGS: Settings = { on: true, volume: 0.6, sound: "orchestra", over: false, skip: [] };

/** One-off messages, through chrome.runtime.sendMessage. */
export type Message =
  /** content, popup → background: have the player ready. */
  | { to: "background"; t: "wake" }
  /** player → background: I'm up. Answered with a Briefing. */
  | { to: "background"; t: "hello" }
  /** player → background: how much it has played today, for the next player. */
  | { to: "background"; t: "remember"; tally: Tally }
  /** background → player */
  | { to: "player"; t: "settings"; settings: Settings }
  | { to: "player"; t: "outside"; audible: boolean }
  /** popup → player: let me hear this one. */
  | { to: "player"; t: "sample"; sound: string };

export interface Briefing {
  readonly settings: Settings;
  readonly tally: Tally | null;
  /** What other tabs have been up to, wall-clock seconds. */
  readonly others: Noise;
}

/** content → player, down the port named "reply". */
export type FromTab =
  /** `keep`: may it count towards the day? Not from a private window. */
  | { t: "event"; event: ReplyEvent; front: boolean; keep: boolean }
  | { t: "look"; front: boolean };
/** player → content. A hidden tab's own timers can be a minute late. This isn't. */
export type ToTab = { t: "nudge" };

/** popup → player, down the port named "popup": the tab it's open over. */
export type FromPopup = { t: "over"; tab: number | undefined };
/** player → popup, down the same one. quiet: another tab has the floor. */
export type ToPopup = { t: "now"; quiet: boolean; trouble: Trouble };

/** blocked: the browser won't start the sound. broken: something of ours fell over. */
export type Trouble = "" | "blocked" | "broken";

/** popup → content: are you there? Answered with a site id. */
export const WHERE = "music-to-my-ai:where";

export const send = <T = unknown>(m: Message): Promise<T | undefined> =>
  chrome.runtime.sendMessage(m).catch(() => undefined) as Promise<T | undefined>;

/** From one of our own pages, and not from a script inside someone else's. */
export const isOurs = (from: chrome.runtime.MessageSender | undefined): boolean =>
  !from?.tab || (from.url ?? "").startsWith(chrome.runtime.getURL(""));

export const isFor = <W extends Message["to"]>(who: W, m: unknown): m is Extract<Message, { to: W }> =>
  typeof m === "object" && m !== null && (m as { to?: unknown }).to === who;
