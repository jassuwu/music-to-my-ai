import type { Gesture, Place, ReplyEvent, Stroke } from "../core/types";
import type { Tally } from "../stage/house";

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
  readonly on: boolean;
  /** 0-1, as the slider shows it. */
  readonly volume: number;
  /** A direction id. */
  readonly sound: string;
  /** Only play tabs that aren't in front. */
  readonly away: boolean;
  /** Site ids it stays out of. */
  readonly skip: readonly string[];
}

export const SETTINGS: Omit<Settings, "sound"> = { on: true, volume: 0.6, away: false, skip: [] };

/** A finished reply, as the player remembers it: when, how much, what kind. */
export interface Kept {
  readonly from: string;
  readonly events: readonly ReplyEvent[];
}

/** One-off messages, through chrome.runtime.sendMessage. */
export type Message =
  /** content → background: a reply is coming, have the player ready. */
  | { to: "background"; t: "wake" }
  /** player → background: I'm up. Answered with a Briefing. */
  | { to: "background"; t: "hello" }
  /** player → background: keep this for me. */
  | { to: "background"; t: "remember"; tally: Tally; kept: Kept | null }
  /** popup → background: what did it last play? Answered with Kept | null. */
  | { to: "background"; t: "last" }
  /** background → player */
  | { to: "player"; t: "settings"; settings: Settings }
  | { to: "player"; t: "outside"; audible: boolean }
  /** popup → player: let me hear this one. */
  | { to: "player"; t: "again"; sound: string }
  | { to: "player"; t: "hush" };

export interface Briefing {
  readonly settings: Settings;
  readonly tally: Tally | null;
  readonly kept: Kept | null;
  readonly audible: boolean;
}

/** content → player, down the port named "reply". */
export type FromTab = { t: "event"; event: ReplyEvent; front: boolean } | { t: "look"; front: boolean };
/** player → content. A hidden tab's own timers can be a minute late. This isn't. */
export type ToTab = { t: "nudge" };

/** player → popup, down the port named "popup". */
export type ToPopup =
  /** Everything there is to draw right now: a reply under way, or the last one. */
  | { t: "sofar"; events: readonly ReplyEvent[] }
  | { t: "begin" }
  | { t: "stroke"; stroke: Stroke; now: number }
  | { t: "gestures"; list: readonly Gesture[]; now: number }
  | { t: "now"; playing: readonly { from: string; place: Place }[]; quiet: boolean; again: boolean };

/** popup → content: is this a page you read? Answered with a site id. */
export const WHERE = "music-to-my-ai:where";

export const send = <T = unknown>(m: Message): Promise<T | undefined> =>
  chrome.runtime.sendMessage(m).catch(() => undefined) as Promise<T | undefined>;

export const isFor = <W extends Message["to"]>(who: W, m: unknown): m is Extract<Message, { to: W }> =>
  typeof m === "object" && m !== null && (m as { to?: unknown }).to === who;
