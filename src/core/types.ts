/**
 * The contracts. Four small steps between a word arriving and a sound:
 *
 *   Arrival   text landed, and where on the page        (has the words)
 *   Stroke    what a musician needs to know about it    (does not)
 *   Gesture   notes, with times                         (the score)
 *   samples   what comes out of the speaker
 *
 * The words stop at the first arrow. Everything past `read/` sees lengths,
 * punctuation and position, never text, so nothing downstream could leak a
 * private chat even by accident.
 *
 * The one rule: every Gesture is caused by a Stroke, or by the reply ending.
 * Nothing sounds because a clock ticked.
 */

/** Where on the page a piece of text landed. */
export type Place =
  | "thinking"
  | "prose"
  | "heading"
  | "list"
  | "quote"
  | "table"
  | "code"
  | "tool";

/** Text that just landed. Produced by a site adapter; never leaves the tab. */
export interface Arrival {
  /** Seconds, on the stage's audio clock. */
  readonly at: number;
  readonly text: string;
  readonly place: Place;
  /** Changes whenever a new block starts: paragraph, item, code block, cell row. */
  readonly block: number;
  /** Heading level 1-6, list nesting 1+, otherwise 0. */
  readonly level: number;
  /** 1-based position among siblings: third item, second row. 0 when it has none. */
  readonly ordinal: number;
  /** A list with dots. It counts all the same, but nobody sees the numbers. */
  readonly dots?: boolean;
}

/** How a piece of text leaves off, weakest to strongest. */
export type Stop =
  | "none" // mid-word
  | "word" // on a space
  | "clause" // , ; : — )
  | "line" // a newline inside code
  | "sentence" // . !
  | "question"; // ?

/**
 * One piece of a reply, without the words. This is what composers hear.
 * Strokes can be added together (see `music/gather`), which is how one note
 * comes to stand for a token, a word, or a whole clause.
 */
export interface Stroke {
  readonly type: "stroke";
  readonly stream: string;
  readonly at: number;
  readonly chars: number;
  readonly words: number;
  /** Newlines in it. Mostly code. */
  readonly lines: number;
  readonly place: Place;
  readonly level: number;
  readonly ordinal: number;
  /** The first text of a new block. */
  readonly opens: boolean;
  /** The first text of a new sentence (or line, in code). */
  readonly begins: boolean;
  /** Strongest boundary in it. */
  readonly stop: Stop;
  /** Characters after that boundary: 0 means it ends right on it. */
  readonly past: number;
  /** Leading whitespace of the current line of code, in levels. 0 elsewhere. */
  readonly indent: number;
  /** The sentence so far reads like a question. A guess, from how it opened. */
  readonly asking: boolean;
  /** Sentences finished so far in this block, and blocks so far in this reply. */
  readonly sentence: number;
  readonly block: number;
  /** Characters so far in this sentence, and in the reply, before this stroke. */
  readonly sofar: number;
  readonly total: number;
  /**
   * 0-1, for a composer to lean on where nothing else differs. In the lab it's
   * hashed from the text, so runs repeat. In the extension it's a dice throw:
   * a hash can be looked up, and then it's a word.
   */
  readonly grain: number;
}

export interface Begin {
  readonly type: "begin";
  readonly stream: string;
  readonly at: number;
  /** Site id, for a voice per model. */
  readonly from: string;
  /** Stable per conversation, so a conversation can keep its key. */
  readonly seed: number;
}

export interface End {
  readonly type: "end";
  readonly stream: string;
  readonly at: number;
  /**
   * done     it finished
   * stopped  someone pressed stop
   * lost     the tab closed or the connection died
   */
  readonly how: "done" | "stopped" | "lost";
  /** The last sentence was a question: the turn is yours. */
  readonly asked: boolean;
}

export type ReplyEvent = Begin | Stroke | End;

/** How the listener is placed. Set by the stage, read by composers. */
export interface Scene {
  /** 1: this tab is in front of you. 0: it's in the next room. Per stream. */
  readonly near: number;
  /** 0 fresh, 1 you've had hours of this. Thins and quiets. */
  readonly tired: number;
  /** Streams sounding right now, this one included. */
  readonly voices: number;
  /** Which chair this stream sits in, 0-based and stable while it streams. */
  readonly seat: number;
  /** Local time of day in hours, 0-24. */
  readonly hour: number;
}

export const AT_HAND: Scene = { near: 1, tired: 0, voices: 1, seat: 0, hour: 10 };

/** Who's in the orchestra. */
export type Player =
  | "violins" | "violas" | "celli" | "basses"
  | "flute" | "oboe" | "clarinet" | "bassoon"
  | "horn" | "trumpet" | "trombone" | "tuba"
  | "harp" | "timpani" | "cymbal" | "glock";

/** What part a note plays. Instruments may voice them differently. */
export type Role = "lead" | "inner" | "bass" | "color";

export interface Note {
  readonly type: "note";
  readonly stream: string;
  /** Seconds. Never earlier than the event that caused it. */
  readonly at: number;
  /** Fractional is allowed: 69 is A440, 69.14 is a just-tuned shade of it. */
  readonly midi: number;
  /** 0-1. Loudness and tone move together, as they do on an instrument. */
  readonly vel: number;
  /** Seconds until it's let go. Infinity: until a Damp. */
  readonly hold: number;
  readonly role: Role;
  /** Whose note it is, when there's more than one instrument. */
  readonly who?: Player;
  /** How it's played: sus, spic, pizz, stac, pluck, hit, roll, swell. */
  readonly art?: string;
  /** -1 left, 1 right. */
  readonly pan: number;
  /** 1 close, 0 next room. Copied from the scene. */
  readonly near: number;
  /** Time of the stroke that caused it, to check the one rule with. */
  readonly cause: number;
  /** Free for a direction's own instrument: a slide target, a muted stroke. */
  readonly hint?: Readonly<Record<string, number>>;
}

/** Let go: pedal up, hand on the strings. */
export interface Damp {
  readonly type: "damp";
  readonly stream: string;
  readonly at: number;
  /** Seconds the damping takes. 0.1 is a hand, 1.5 is a pedal easing up. */
  readonly over: number;
  readonly cause: number;
}

export type Gesture = Note | Damp;

/**
 * Turns events into notes. One composer hears every stream at once, so two
 * replies are one piece of music and not two radios.
 */
export interface Composer {
  /** Called as each event lands. Returns whatever should sound for it. */
  hear(event: ReplyEvent, scene: Scene): Gesture[];
  /**
   * Called about every 10 ms while anything streams. Only for releasing
   * something a stroke already caused (a gathered note coming due, the rest of
   * a rolled chord). Starting something new here breaks the one rule.
   */
  tick(now: number): Gesture[];
}

/** Turns notes into sound. Runs on the audio thread: no allocation in render. */
export interface Instrument {
  play(gesture: Gesture): void;
  /** Adds `n` frames into l and r, starting where the last call left off. */
  render(l: Float32Array, r: Float32Array, n: number): void;
  /** Nothing left ringing. The stage may stop the clock. */
  readonly silent: boolean;
}

/** One complete answer to "what should this sound like". */
export interface Direction {
  readonly id: string;
  /** What the listener sees. Lower case, one or two words. */
  readonly name: string;
  /** A few words for someone choosing. */
  readonly about?: string;
  /** Pack ids under assets/packs, loaded before build(). */
  readonly packs: readonly string[];
  /** Same seed, same music for the same events. */
  compose(seed: number): Composer;
  build(sampleRate: number, packs: ReadonlyMap<string, Pack>, seed: number): Instrument;
}

/** A set of recorded notes, decoded. See docs/packs.md for the file format. */
export interface Pack {
  readonly id: string;
  readonly rate: number;
  readonly zones: readonly Zone[];
}

export interface Zone {
  /** Fractional MIDI: the pitch actually measured in the recording. */
  readonly root: number;
  /** Velocity this take was played at, 0-1, ordered soft to loud. */
  readonly vel: number;
  /** Round robin: alternate takes of the same note. */
  readonly take: number;
  /** note, or something the instrument does besides notes. */
  readonly kind: "note" | "release" | "noise";
  /** One or two channels, trimmed so the attack is at 0. */
  readonly channels: readonly Float32Array[];
  /** dBFS RMS, so instruments can level themselves: the first 400 ms, or the loop of a note that has one. */
  readonly level: number;
  /** In a pack of many instruments. */
  readonly inst?: string;
  readonly art?: string;
  /** Seconds into the file. A note held longer goes round this. */
  readonly loop?: readonly [number, number];
  /** Seconds until it speaks: 6 dB under where it settles. */
  readonly ready?: number;
  /** Seconds until a swell gets to the top. */
  readonly peak?: number;
}
