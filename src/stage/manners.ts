/**
 * When something else is making sound, and how long after it stops to wait.
 *
 * A ping is over when it's over. A call isn't: its tab goes quiet the whole time
 * you're the one talking. So the more of something there has been lately, the
 * longer the wait, and coming back too early makes the next wait longer.
 *
 * Pure, and small enough to be kept: whoever remembers it may be put to sleep.
 */
export interface Noise {
  readonly on: boolean;
  /** When it last started or stopped, seconds. */
  readonly at: number;
  /** Seconds of it there have been, fading over a few minutes. */
  readonly lately: number;
  /** How long to leave it, once there's been enough to call it a conversation. */
  readonly wait: number;
}

/** After a ping. */
const PING = 4;
/** More than this, lately, isn't pings. */
const PLENTY = 5;
const FADES = 5 * 60;
const WAIT = 90;
const LONGEST = 10 * 60;
/** Nothing for this long and it's a new conversation. */
const OVER = 30 * 60;

export const QUIET: Noise = { on: false, at: -1e9, lately: 0, wait: WAIT };

export function noise(n: Noise, on: boolean, now: number): Noise {
  if (n.on === on) return n;
  const since = Math.max(0, now - n.at);
  if (!on) return { ...n, on, at: now, lately: n.lately + Math.min(FADES, since) };
  const back = now - freeAt(n);
  const wait = since > OVER ? WAIT : n.lately > PLENTY && back > 0 && back < FADES ? Math.min(LONGEST, n.wait * 2) : n.wait;
  return { on, at: now, lately: n.lately * Math.exp(-since / FADES), wait };
}

/** When the floor is free again, if nothing else makes a sound. */
export const freeAt = (n: Noise): number => (n.on ? Infinity : n.at + (n.lately > PLENTY ? n.wait : PING));
