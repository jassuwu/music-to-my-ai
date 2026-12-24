import { pick, rng, type Rng } from "../../music/rng";
import { BOOKS, HARMONY, HEIGHTS, IDEAS, LINES, ROADS, type Book, type Country, type Degree, type Harmony } from "./book";

/**
 * What everyone in the room is playing: a tuning, a capo, a tune and where we
 * are in the harmony. One of these however many replies are streaming, so two
 * guitars are a duet and not two radios.
 */
const mix = (...xs: number[]): number => {
  let h = 2166136261;
  for (const x of xs) {
    h ^= Math.round(x * 1000003) | 0;
    h = Math.imul(h, 16777619);
    h ^= h >>> 13;
  }
  return h >>> 0;
};

/** Ways a long reply can go before it comes home. */
const TRIPS: readonly (readonly Country[])[] = [
  ["home", "warm", "blue", "home", "far"],
  ["home", "blue", "warm", "far", "home"],
  ["home", "warm", "far", "blue", "warm"],
];

export class Song {
  readonly book: Book;
  readonly capo: number;
  readonly r: Rng;
  /** The idea this piece is about, and the other one. */
  readonly ideas: readonly (readonly [readonly number[], readonly number[]])[];
  readonly heights: readonly number[];
  private readonly drift: number;
  /** A lilt for the right hand, chosen once: which picking figures this piece is made of. */
  readonly figure: number;
  private readonly trip: readonly Country[];
  private stop = 0;
  private stay = 0;
  private road: readonly Degree[];
  private last = "";
  private at = 0;
  /** Paragraphs so far, everyone's. */
  verse = 0;
  chord: Degree;

  constructor(seed: number, conversation: number, turn: number, hour: number) {
    // The conversation picks the guitar; the hour and the turn move the capo.
    // Not the seed: that's new every time the player is opened, and a conversation goes on.
    const own = rng(mix(29, conversation));
    own();
    const book = Math.floor(own() * BOOKS.length);
    this.book = BOOKS[book]!;
    const part = hour < 5 || hour >= 22 ? 0 : hour < 11 ? 2 : hour < 17 ? 1 : 0;
    this.capo = Math.min(4, Math.floor(own() * 3) + part);
    this.r = rng(mix(seed, conversation, turn, 7));
    const first = Math.floor(this.r() * IDEAS.length);
    const step = 1 + Math.floor(this.r() * (IDEAS.length - 1));
    this.ideas = [IDEAS[first]!, IDEAS[(first + step) % IDEAS.length]!];
    this.heights = pick(this.r, HEIGHTS);
    this.drift = Math.floor(this.r() * LINES.length);
    this.figure = Math.floor(this.r() * 4);
    this.trip = pick(this.r, TRIPS);
    this.road = this.choose();
    this.chord = this.road[0]!;
  }

  get harmony(): Harmony {
    return HARMONY[this.chord];
  }

  /** The chord after this one, for a bass line that wants to walk there. */
  get next(): Degree {
    return this.road[(this.at + 1) % this.road.length]!;
  }

  private choose(): readonly Degree[] {
    const roads = ROADS[this.trip[this.stop % this.trip.length]!];
    // Never the same road twice running, and never starting on the chord we're on.
    const fresh = roads.filter((x) => x.join() !== this.last && x[0] !== this.chord);
    const road = pick(this.r, fresh.length ? fresh : roads);
    this.last = road.join();
    return road;
  }

  /** On to the next chord. */
  step(): void {
    this.at += 1;
    if (this.at >= this.road.length) {
      // Round again once is a verse. Twice is a loop.
      this.stay += 1;
      if (this.stay > 1 || this.road.length > 4) {
        this.road = this.choose();
        this.stay = 0;
      }
      this.at = 0;
    }
    this.chord = this.road[this.at]!;
  }

  /** A new paragraph: a new road, and every so often a new country. */
  paragraph(): void {
    this.verse += 1;
    if (this.verse % 4 === 0) this.stop += 1;
    this.road = this.choose();
    this.at = 0;
    this.stay = 0;
    this.chord = this.road[0]!;
  }

  /** A heading: the harmony moves house. */
  move(): void {
    this.stop += 1;
    this.verse += 1;
    this.road = this.choose();
    this.at = 0;
    this.stay = 0;
    this.chord = this.road[0]!;
  }

  /** Somewhere in particular, for as long as it takes. */
  go(chord: Degree): void {
    this.chord = chord;
  }

  /** The scale step at or just under a pitch. Step 0 is the key. */
  degree(midi: number): number {
    const from = midi - this.book.tonic - this.capo;
    const octave = Math.floor(from / 12);
    const rest = from - octave * 12;
    let d = 6;
    while (d > 0 && this.harmony.scale[d]! > rest) d--;
    return octave * 7 + d;
  }

  /** Scale step to MIDI, in the chord's own scale. */
  tune(degree: number): number {
    const scale = this.harmony.scale;
    const octave = Math.floor(degree / 7);
    return this.book.tonic + this.capo + scale[degree - octave * 7]! + 12 * octave;
  }

  /** Which way the line under the tune goes at the nth chord of a paragraph. */
  lean(n: number): number {
    const line = LINES[(this.drift + this.verse) % LINES.length]!;
    return line[n % line.length]!;
  }

  /** Semitones above the key, 0-11. */
  pc(midi: number): number {
    return (((Math.round(midi) - this.book.tonic - this.capo) % 12) + 12) % 12;
  }
}
