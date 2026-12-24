/**
 * When something else is making sound, and how long after it stops to wait.
 *
 * A ping is over when it's over. A call isn't: its tab goes quiet the whole time
 * you're the one talking. So sound that goes on for longer than a ping is
 * waited for, longer the more of it there has been, and coming back in the
 * middle of a conversation makes the next wait longer still.
 *
 * Pure, and small enough to be kept: whoever remembers it may be put to sleep.
 */
export interface Noise {
  readonly on: boolean;
  /** When it last started or stopped, seconds. */
  readonly at: number;
  /** Seconds of it there have been, pings aside, fading over a few minutes. */
  readonly lately: number;
  /** The longest to leave it, for now. */
  readonly wait: number;
  /** It started again just after we'd come back. */
  readonly early: boolean;
}

/** After a ping. */
const PING = 4;
/** As long as a ping can last. Chrome says a tab's making sound for two seconds after it has stopped. */
const BLIP = 3.6;
/** Seconds to wait for each second there's been. "hello", and it's a minute. */
const EACH = 15;
/** This much of it is somebody talking, not a long chime. */
const TALK = 10;
/** And this much is a conversation, so coming back early was a mistake. */
const CHAT = 30;
/** More than this is no surer sign of a call. */
const MOST = 90;
const FADES = 5 * 60;
const WAIT = 90;
const LONGEST = 10 * 60;
/** Nothing for this long and it's a new conversation. */
const OVER = 30 * 60;

export const QUIET: Noise = { on: false, at: -1e9, lately: 0, wait: WAIT, early: false };

export function noise(n: Noise, on: boolean, now: number): Noise {
  if (n.on === on) return n;
  // The clock can be put back.
  const since = Math.max(0, now - n.at);
  if (on) {
    const back = since - hold(n);
    return { on, at: now, lately: n.lately * Math.exp(-since / FADES), wait: since > OVER ? WAIT : n.wait, early: back > 0 && back < FADES };
  }
  if (since <= BLIP) return { ...n, on, at: now };
  // Faded this far, it was some other conversation, however many pings since.
  const was = n.lately < 1 ? WAIT : n.wait;
  const wait = n.early && n.lately > CHAT ? Math.min(LONGEST, was * 2) : was;
  return { ...n, on, at: now, lately: Math.min(MOST, n.lately + since), wait };
}

/** How long to leave it once it stops. */
const hold = (n: Noise): number => Math.max(PING, n.lately > TALK ? n.wait : Math.min(n.wait, n.lately * EACH));

/** Seconds until the floor is free, if nothing else makes a sound. 0 when it is. */
export function left(n: Noise, now: number): number {
  if (n.on) return Infinity;
  const ago = now - n.at;
  // Stopped an hour from now: that's the clock, not a call.
  return ago < -PING ? 0 : Math.max(0, hold(n) - ago);
}
