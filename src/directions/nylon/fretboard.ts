/**
 * Six strings and a left hand. The composer keeps one of these for every
 * guitar it plays, and nothing gets written that four fingers couldn't hold.
 *
 * Strings are 0-5, low to high. Frets are counted from the capo: 0 is open,
 * -1 is a string left out of the chord.
 */
export type Frets = readonly number[];

export const STRINGS = 6;
/** Nut to bridge, millimetres. */
const SCALE = 650;
/** Index to little finger, stretched but not strained. */
const STRETCH = 108;

/** Where a fret is, in millimetres from the nut. */
const along = (fret: number): number => SCALE * (1 - Math.pow(2, -fret / 12));

/** Fingers a shape needs, or 99 if no hand could hold it. */
export function fingers(frets: Frets, capo = 0): number {
  let low = 99;
  let high = 0;
  let count = 0;
  for (let s = 0; s < STRINGS; s++) {
    const f = frets[s]!;
    if (f <= 0) continue;
    count++;
    if (f < low) low = f;
    if (f > high) high = f;
  }
  if (count === 0) return 0;
  if (along(high + capo) - along(low + capo) > STRETCH) return 99;
  // One finger can lie across several strings, if none under it is meant to be open.
  let from = -1;
  let to = -1;
  let under = 0;
  for (let s = 0; s < STRINGS; s++) {
    if (frets[s] !== low) continue;
    if (from < 0) from = s;
    to = s;
    under++;
  }
  let barre = under > 1;
  for (let s = from; barre && s <= to; s++) if (frets[s] === 0) barre = false;
  const need = barre ? count - under + 1 : count;
  return need <= 4 ? need : 99;
}

export const playable = (frets: Frets, capo = 0): boolean => fingers(frets, capo) <= 4;

/** Lowest fretted fret, or 0 when the hand is off the neck. */
export function position(frets: Frets): number {
  let low = 99;
  for (const f of frets) if (f > 0 && f < low) low = f;
  return low === 99 ? 0 : low;
}

/** "x 0 2 2 4 2" to numbers. */
export const parse = (text: string): number[] => text.split(/\s+/).map((c) => (c === "x" ? -1 : Number(c)));

export class Neck {
  /** The chord the hand is holding. */
  shape: number[] = [0, 0, 0, 0, 0, 0];
  /** Where every string is stopped right now: the chord, plus whatever the tune needs. */
  readonly now: number[] = [0, 0, 0, 0, 0, 0];
  /** MIDI each string last sounded, and when. */
  readonly pitch: number[] = [0, 0, 0, 0, 0, 0];
  readonly since: number[] = [-99, -99, -99, -99, -99, -99];
  private readonly trial: number[] = [0, 0, 0, 0, 0, 0];
  /** Open strings the chord has no use for that are still ringing. */
  private readonly loose: boolean[] = [false, false, false, false, false, false];
  /** Strings the hand has left since the last note: they stop ringing. */
  private left = 0;

  constructor(
    readonly open: readonly number[],
    readonly capo: number,
  ) {}

  midi(string: number, fret: number): number {
    return this.open[string]! + this.capo + fret;
  }

  /** 0: a finger is free. 1: only if the tune's last finger comes up. -1: can't. */
  reach(string: number, fret: number): number {
    const { trial, now, shape } = this;
    for (let s = 0; s < STRINGS; s++) trial[s] = now[s]!;
    trial[string] = fret;
    if (playable(trial, this.capo)) return 0;
    for (let s = 0; s < STRINGS; s++) if (s !== string) trial[s] = shape[s]!;
    return playable(trial, this.capo) ? 1 : -1;
  }

  /** Put a finger down (or take it off) and say the string has been played. */
  stop(string: number, fret: number, at: number): void {
    if (this.reach(string, fret) !== 0) {
      for (let s = 0; s < STRINGS; s++) if (s !== string && this.now[s] !== this.shape[s]) this.lift(s, this.shape[s]!);
    }
    this.now[string] = fret;
    this.pitch[string] = this.midi(string, fret);
    this.since[string] = at;
    // Playing a string is its own way of stopping what was on it.
    this.left &= ~(1 << string);
    this.loose[string] = false;
    for (let s = 0; s < STRINGS; s++) if (this.loose[s] && !this.clear(s, this.now)) this.hush(s);
  }

  /** Could this string ring open under a hand held like that? */
  private clear(string: number, hand: readonly number[]): boolean {
    for (let s = 0; s < STRINGS; s++) this.trial[s] = hand[s]!;
    this.trial[string] = 0;
    return playable(this.trial, this.capo);
  }

  private hush(string: number): void {
    this.left |= 1 << string;
    this.loose[string] = false;
  }

  private lift(string: number, to: number): void {
    if (this.now[string] !== to) this.left |= 1 << string;
    this.now[string] = to;
  }

  /** The hand moves. Open strings the new chord can live with go on ringing. */
  move(shape: Frets, keep: (midi: number) => boolean): void {
    this.shape = [...shape];
    for (let s = 0; s < STRINGS; s++) {
      const to = shape[s]!;
      const was = this.now[s]!;
      const ringing = was === 0 || (was < 0 && this.loose[s]!);
      // A finger lying across the neck lies across this string too.
      const stays = keep(this.pitch[s]!) && (to > 0 ? was === to : ringing && (to === 0 || this.clear(s, shape)));
      if (!stays) this.left |= 1 << s;
      this.loose[s] = stays && to < 0;
      this.now[s] = to;
    }
  }

  /** A note that was going to be played wasn't: whatever it was going to stop still has to stop. */
  undo(string: number, lift: number): void {
    this.left |= lift | (1 << string);
  }

  /** Bit per string that stopped ringing since last asked. */
  lifted(): number {
    const mask = this.left;
    this.left = 0;
    return mask;
  }
}
