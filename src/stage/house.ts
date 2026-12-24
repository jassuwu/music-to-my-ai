import type { Begin, ReplyEvent, Scene } from "../core/types";
import { left, noise, QUIET, type Noise } from "./manners";

/**
 * Front of house. Decides who is heard, from how far away, how loud, and when
 * nobody should be. Pure: it's told facts and the time, and it answers. No
 * browser, no clock of its own, so a whole day can be put through it in a test.
 */
export interface Wishes {
  /** 0-1, from the slider. */
  readonly volume: number;
  readonly muted: boolean;
  /** Only play what you aren't watching. */
  readonly away: boolean;
  /** Play even when another tab is making sound. */
  readonly over: boolean;
  /** Sites it stays out of. */
  readonly skip: readonly string[];
}

export const WISHES: Wishes = { volume: 0.6, muted: false, away: false, over: false, skip: [] };

/** Three replies are an ensemble. Four are a pub. */
const CHAIRS = 3;
/** Seconds for "in front of you" to become "in the next room", and back. */
const WALK = 1.2;
/** Silent this long and someone else can have the chair: an agent can wait on a test for an hour. */
const LAPSE = 20;
/** Minutes of steady playing that make the last quarter hour feel full. */
const LATELY = 15 * 60;
/** Minutes of sound in a day after which it's as tired as the day can make it. */
const ENOUGH = 90 * 60;
/** Quiet this long (a night, a long lunch and a meeting) wipes the slate. */
const REST = 5 * 3600;
/** dB off the top when fully tired. The composer thins out as well. */
const WEARY = 5;

interface Guest {
  readonly id: string;
  readonly begin: Begin;
  seat: number;
  near: number;
  /** Where it's walking to: 1 in front of you, 0 the next room. */
  to: number;
  touched: number;
  /** When it last said something. */
  spoke: number;
  /** Its opening has been played, so its ending is owed. */
  heard: boolean;
  /** Came in late or was cut off: wait for a sentence to start. */
  waiting: boolean;
}

/** How much has been heard, in wall-clock seconds. */
export interface Tally {
  readonly lately: number;
  readonly today: number;
  readonly counted: number;
  readonly lastSound: number;
}

export interface Admitted {
  readonly event: ReplyEvent;
  readonly scene: Scene;
}

export class House {
  private readonly guests = new Map<string, Guest>();
  private wishes: Wishes = WISHES;
  private lately = 0;
  private today = 0;
  private counted = 0;
  private lastSound = -Infinity;
  /** What everyone else is up to. */
  others: Noise = QUIET;

  wish(w: Partial<Wishes>): void {
    this.wishes = { ...this.wishes, ...w };
  }

  /** What to remember when the player is closed between replies. */
  get tally(): Tally {
    const { lately, today, counted, lastSound } = this;
    return { lately, today, counted, lastSound: Math.max(lastSound, 0) };
  }

  restore(t: Tally): void {
    this.lately = t.lately;
    this.today = t.today;
    this.counted = t.counted;
    this.lastSound = t.lastSound;
  }

  /** A stream's tab came to the front, or left it. Or somewhere between, for whoever isn't a tab. */
  look(stream: string, front: boolean | number, now: number): void {
    const g = this.guests.get(stream);
    if (!g) return;
    this.walk(g, now);
    g.to = Number(front);
    // It hasn't made a sound yet, so nobody saw it move.
    if (!g.heard) g.near = g.to;
  }

  /**
   * Some other tab started or stopped making sound: a call, a video, a song.
   * Returns true when that means stopping what's playing.
   */
  outside(audible: boolean, now: number): boolean {
    const was = this.quiet(now);
    this.others = noise(this.others, audible, now);
    const stop = !was && this.quiet(now);
    if (stop) this.interrupt();
    return stop;
  }

  /** True while something other than the reply has the floor. */
  quiet(now: number): boolean {
    return !this.wishes.over && this.left(now) > 0;
  }

  /** Is everything that's being written in front of you, when you only want what isn't? */
  get seen(): boolean {
    return this.wishes.away && this.guests.size > 0 && [...this.guests.values()].every((g) => g.to === 1);
  }

  /** Seconds until the floor is free, if nobody else makes a sound. */
  left(now: number): number {
    return left(this.others, now);
  }

  /** The stage reports how long it has just been sounding. */
  sounded(seconds: number, now: number): void {
    this.rest(now);
    this.lately += seconds;
    this.today += seconds;
    this.lastSound = now;
  }

  /** 0 fresh, 1 worn out. Rises with use, falls with quiet. */
  tired(now: number): number {
    this.rest(now);
    const lately = Math.min(1, this.lately / (LATELY * 0.6));
    const today = Math.min(1, this.today / ENOUGH);
    return Math.min(1, 0.55 * lately + 0.45 * today);
  }

  /** What the master volume should be, linear. */
  level(now: number): number {
    if (this.wishes.muted) return 0;
    // The slider is a hand on a dial: its middle should sound like half.
    const dial = Math.pow(this.wishes.volume, 1.6) * 2.26;
    return dial * Math.pow(10, (-WEARY * this.tired(now)) / 20);
  }

  /** What to play for this event, if anything. Usually one thing. */
  admit(event: ReplyEvent, now: number, hour: number): Admitted[] {
    if (event.type === "begin") {
      const old = this.guests.get(event.stream);
      this.guests.set(event.stream, {
        id: event.stream, begin: event, seat: -1, near: old?.near ?? 1, to: old?.to ?? 1, touched: now, spoke: now, heard: false, waiting: false,
      });
      return [];
    }
    let g = this.guests.get(event.stream);
    if (!g) {
      if (event.type === "end") return [];
      // Joined half way: the player wasn't there for the start.
      const begin: Begin = { type: "begin", stream: event.stream, at: event.at, from: "", seed: 0 };
      g = { id: event.stream, begin, seat: -1, near: 1, to: 1, touched: now, spoke: now, heard: false, waiting: true };
      this.guests.set(event.stream, g);
    }
    this.walk(g, now);

    if (event.type === "end") {
      this.guests.delete(event.stream);
      return g.heard ? [{ event, scene: this.scene(g, now, hour) }] : [];
    }

    if (this.wishes.muted || this.quiet(now) || (this.wishes.away && g.to === 1) || this.wishes.skip.includes(g.begin.from)) {
      // Whatever it was saying is over. Come back on a fresh sentence.
      if (g.heard) {
        this.leave(g);
        return [{ event: { type: "end", stream: g.id, at: event.at, how: "lost", asked: false }, scene: this.scene(g, now, hour) }];
      }
      g.waiting = true;
      return [];
    }
    if (!g.heard) {
      if (g.waiting && !event.begins && !event.opens) return [];
      const left = this.sit(g) ? null : this.swap(g, now);
      if (g.seat < 0) {
        g.waiting = true;
        return [];
      }
      g.heard = true;
      g.waiting = false;
      g.spoke = now;
      const scene = this.scene(g, now, hour);
      const goodbye: Admitted[] = left
        ? [{ event: { type: "end", stream: left.id, at: event.at, how: "lost", asked: false }, scene: this.scene(left, now, hour) }]
        : [];
      return [...goodbye, { event: { ...g.begin, at: event.at }, scene }, { event, scene }];
    }
    g.spoke = now;
    return [{ event, scene: this.scene(g, now, hour) }];
  }

  /** Streams being heard right now. */
  get voices(): number {
    let n = 0;
    for (const g of this.guests.values()) if (g.heard) n++;
    return n;
  }

  private scene(g: Guest, now: number, hour: number): Scene {
    return { near: g.near, tired: this.tired(now), voices: Math.max(1, this.voices), seat: Math.max(0, g.seat), hour };
  }

  /** Find a chair. The reply you're looking at can always have one. */
  private sit(g: Guest): boolean {
    const taken = new Set([...this.guests.values()].filter((x) => x.heard).map((x) => x.seat));
    const chairs = g.to === 1 ? CHAIRS + 1 : CHAIRS;
    for (let s = 0; s < chairs; s++) {
      if (!taken.has(s)) {
        g.seat = s;
        return true;
      }
    }
    return false;
  }

  /**
   * No chair free. Someone who has gone quiet gives theirs up to anyone, and
   * someone further off to someone nearer: the furthest first, then whoever has
   * been quiet longest. They come back on a fresh sentence.
   */
  private swap(g: Guest, now: number): Guest | null {
    let out: Guest | null = null;
    for (const x of this.guests.values()) {
      if (!x.heard || (now - x.spoke < LAPSE && x.to > g.to - 0.05)) continue;
      if (!out || x.to < out.to - 0.05 || (x.to < out.to + 0.05 && x.spoke < out.spoke)) out = x;
    }
    if (!out) return null;
    g.seat = out.seat;
    this.leave(out);
    return out;
  }

  private leave(g: Guest): void {
    g.heard = false;
    g.seat = -1;
    g.waiting = true;
  }

  /** Nearness is a walk, not a switch. */
  private walk(g: Guest, now: number): void {
    const k = 1 - Math.exp(-Math.max(0, now - g.touched) / WALK);
    g.near += (g.to - g.near) * k;
    g.touched = now;
  }

  private interrupt(): void {
    for (const g of this.guests.values()) {
      if (g.heard) this.leave(g);
    }
  }

  private rest(now: number): void {
    if (now - this.lastSound > REST) this.today = 0;
    this.lately *= Math.exp(-Math.max(0, now - this.counted) / LATELY);
    this.counted = now;
  }
}
