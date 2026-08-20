/**
 * The script, and the single source of truth for the whole film.
 *
 * One array of blocks in, one timeline out: the chunk arrivals that the
 * picture reveals, and the exact same chunk arrivals that `score/render-score`
 * feeds through `src/core/mapping` and `src/core/sampler` to make the audio.
 * Nothing is synchronised by eye — the note you hear and the text you see are
 * the same object, read twice.
 *
 * Times are seconds, quantised to the frame grid so a chunk can never land
 * between two frames and appear a frame early or late.
 *
 * Imported by both the Remotion bundle and the bun render script, so it stays
 * dependency-free and side-effect-free.
 */

export const FPS = 30;

/** Frame-grid quantiser. Every time in this module goes through it. */
const q = (t: number): number => Math.round(t * FPS) / FPS;

/* ------------------------------------------------------------------ script */

/**
 * The reply is the pitch. It explains the product by being the product, which
 * is the same trick the landing page's demo plays, at length.
 *
 * Blocks exist to change something partway through a sentence — the rate, the
 * instrument, the master volume — exactly as a real session would.
 */
type Block =
  /** Dead air. The extension's resting state, and the film's opening shot. */
  | { readonly kind: "gap"; readonly dur: number }
  /** The human typing. Never makes a sound; only replies do. */
  | { readonly kind: "prompt"; readonly text: string; readonly cps: number }
  /** Text arriving as Chunks. `rate` is chunks/sec, ramped across the block. */
  | {
      readonly kind: "stream";
      readonly id: string;
      readonly text: string;
      readonly rate: readonly [number, number];
      /** Chunk-size targets, cycled. Real sizes are wildly uneven; so are these. */
      readonly sizes?: readonly number[];
      /**
       * Where a Chunk is allowed to end. claude.ai hands over whole words;
       * chatgpt.com's median Chunk is 3 characters and splits them, which is
       * what "char" reproduces.
       */
      readonly mode?: "word" | "char";
      readonly instrument?: string;
      readonly cue?: Cue;
    }
  /**
   * A Voice being picked in the popup. Plays the audition phrase, changes the
   * Instrument every following Chunk is struck on, and arrives with no text of
   * its own: the reply keeps its place while someone clicks through the list.
   */
  | { readonly kind: "audition"; readonly instrument: string; readonly hold: number }
  /** Stream end: the rising three-note tag, and the film's scene change. */
  | { readonly kind: "end"; readonly hold: number }
  /**
   * A control move. The extension keeps the slider and the mute separate and
   * multiplies them — `engine.setVolume(muted ? 0 : volume)` — so this does
   * too, and the popup's two controls read the same events the audio does.
   */
  | {
      readonly kind: "volume";
      readonly via: "slider" | "mute";
      readonly to: number;
      readonly cue?: Cue;
    };

export type Cue = "popup-in" | "slider" | "sites" | "mute-on" | "mute-off";

/** The default volume the extension ships with. */
const VOLUME = 0.6;

/**
 * Chunk-size spreads. claude.ai's median is 33 characters, chatgpt.com's is 3;
 * a fixed split sounds metronomic and undersells the thing.
 */
const PROSE = [13, 21, 9, 26, 16, 11, 30, 7] as const;
const FAST = [7, 12, 5, 15, 9, 6, 18, 4] as const;
const TIGHT = [3, 5, 3, 4] as const;
/* The two lines the mapping draws. Past 80 characters a Chunk crosses
   `weightOf` 0.5 and its note drops an octave; past 318 it crosses 0.8 and
   picks up a sub-octave underneath. SURGE straddles the first, FLOOD sits over
   it, and TORRENT crosses the second — so the climb ends on the heaviest thing
   the mapping can produce without anyone writing a special case for it. */
const SURGE = [22, 34, 18, 45, 28, 38] as const;
const FLOOD = [72, 104, 58, 132, 88] as const;
const TORRENT = [360, 430, 330, 400] as const;
/* Past 800 characters `weightOf` saturates, so DELUGE is not about weight any
   more. It is about how fast a page can fill. */
const DELUGE = [560, 700, 480, 620] as const;



const SCRIPT: readonly Block[] = [
  { kind: "gap", dur: 0.7 },
  { kind: "prompt", text: "what am i listening to?", cps: 26 },
  { kind: "gap", dur: 0.85 },

  // Sparse and slow. One note, alone, with room around it.
  {
    kind: "stream",
    id: "open",
    text: "one note just played. that was a piece of this reply landing on the page.",
    rate: [1.4, 2.4],
    sizes: PROSE,
  },
  {
    kind: "stream",
    id: "claim",
    text: "\n\nnothing is looping underneath. no backing track is waiting for me to finish. every sound you hear is text arriving.",
    rate: [2.6, 4.4],
    sizes: PROSE,
  },
  {
    kind: "stream",
    id: "tease",
    text: "\n\nask for a long one and you get a longer piece of music:",
    rate: [4.6, 6.2],
    sizes: FAST,
    cue: "popup-in",
  },

  // The flood, in four gears. Nobody is meant to read it, and that is the
  // point: the rate holds near chatgpt.com's measured 6.6 Chunks/sec while the
  // Chunks get fatter, so the text accelerates from 190 to about 3,000
  // characters a second. The Voice changes at every gear, which is a thing a
  // person does mid-answer and which the mapping does not care about at all —
  // the walk keeps its place and only the recording underneath it changes.
  {
    kind: "stream",
    id: "flood-a",
    text: "\n\nhere is one. the pace you are hearing is not a tempo anyone set. it is how fast the words are handed to the page, which is how fast a model gets to the end of a thought. the notes are not chasing the text and the text is not waiting for the notes. there is one event and it happens twice, once as characters and once as a struck string. a clause lands in a burst. a full stop lands a little heavier.",
    rate: [5.2, 6.6],
    sizes: SURGE,
  },
  {
    kind: "stream",
    id: "flood-b",
    text: " none of this is generated. no model is choosing notes, there is no midi file, and nothing is being faded in underneath. there is a scale, a walk across it, and a rule that says one arrival makes one sound. that rule is four lines long and it has not changed since the first prototype. quantize the arrivals and you get a drum machine. hold the notes and you get a pad. let them fall exactly where they land and you get whatever this is. every other version got thrown away in an afternoon.",
    rate: [6.6, 6.6],
    sizes: FLOOD,
    instrument: "harp",
  },
  {
    kind: "stream",
    id: "flood-c",
    text: " so the shape of a reply is the shape of the music, and the shape of a reply is not something anyone designs. a short answer is a phrase. a hedged one is a stutter. a confident one runs. an answer that stops to think leaves a rest in the middle of the bar, and an answer that dumps a paragraph, like this one, turns into a run of low notes, because the mapping reads a big arrival as mass rather than as volume. that is the only clever thing in the whole extension and it is nine lines long. everything else is bookkeeping. find the element that is growing, coalesce the mutations into one event per callback, hand the event to a sampler, get out of the way.",
    // Slowing while the Chunks balloon: still over 1,400 characters a second,
    // but far enough apart that burst-thinning leaves them at full weight.
    rate: [5.0, 4.0],
    sizes: TORRENT,
    instrument: "piano",
  },
  {
    kind: "stream",
    id: "flood-d",
    text: " and the thing nobody expects is that it is not random. the same reply always makes the same piece, because the pitch comes from a hash of the text and the walk is deterministic, so if you regenerate an answer and it comes back word for word you hear the same phrase again, and if it comes back a little different you hear a phrase that is recognisably a cousin of the first one. two answers to the same question sound related the way two takes of the same song sound related. that was not designed either. it fell out of wanting the thing to be reproducible so it could be tested, and then it turned out to be the most musical property in here. there is a version of this that picks a key and a tempo and a chord progression and gives you something much more like a song, and it is worse, because it stops telling you anything about the answer. this one is a readout. it is a needle on a dial that happens to be tuned to a pentatonic scale, and the reason it never sounds wrong is that a pentatonic scale cannot really sound wrong, which is a cheat, and it is the only cheat in here. everything else is arithmetic on the length of a string. the burst-thinning is two lines. the octave drop is one. the sub-octave under these enormous arrivals is four, and it exists because a code block landing in one callback sounded thin without it. six voices sit on top of all of that and none of them change a single one of those numbers. they change which recording gets played back at which rate, which is why switching voice mid-answer does not break the phrase, it re-scores it. you can hear that happening right now, if you were listening instead of reading, which you are not, because you are reading. you have now read further into this paragraph than anyone watching will, which is fine, because it is not here to be read. it is here to be heard.",
    rate: [5.0, 5.5],
    sizes: DELUGE,
    // Back to the default for the peak, and not for sentiment: bass sits low
    // enough that `mapChunk`'s sample-shift budget refuses it a sub-octave, so
    // the heaviest arrivals in the film would land on the quietest voice in the
    // roster. Bass gets its turn in the popup instead.
    instrument: "kalimba",
  },

  // Room for the heaviest notes in the film to ring out.
  { kind: "gap", dur: 0.55 },

  {
    kind: "stream",
    id: "after",
    text: "\n\nnone of that was a special case. it is one rule, on a lot of text.",
    rate: [4.6, 6.0],
    sizes: FAST,
  },

  // Picking a voice plays it, so the film picks them. The reply holds its place
  // while that happens, the way a page does while someone is in the popup.
  {
    kind: "stream",
    id: "voices",
    text: "\n\nsix voices. picking one plays it.",
    rate: [5.4, 5.4],
    sizes: FAST,
  },
  { kind: "audition", instrument: "acoustic-guitar", hold: 0.8 },
  { kind: "audition", instrument: "bass", hold: 0.8 },
  { kind: "audition", instrument: "sitar", hold: 0.8 },

  {
    kind: "stream",
    id: "slider",
    text: "\n\none volume slider,",
    rate: [3.4, 3.4],
    sizes: FAST,
    instrument: "kalimba",
    cue: "slider",
  },
  { kind: "volume", via: "slider", to: 0.32 },
  {
    kind: "stream",
    id: "sites",
    text: " a checkbox per site,",
    rate: [4.4, 5.6],
    sizes: FAST,
    cue: "sites",
  },
  { kind: "volume", via: "slider", to: 0.9 },
  {
    kind: "stream",
    id: "mute-say",
    text: " and mute on ⌘⇧M.",
    rate: [5.0, 5.0],
    sizes: TIGHT,
    mode: "char",
  },

  // The best demo of a mute is watching the text keep coming without it.
  { kind: "volume", via: "mute", to: 0, cue: "mute-on" },
  {
    kind: "stream",
    id: "muted",
    text: "\n\nthe words keep coming. they just stopped playing.",
    rate: [3.6, 3.6],
    sizes: FAST,
  },
  { kind: "volume", via: "mute", to: 1, cue: "mute-off" },
  {
    kind: "stream",
    id: "close",
    text: "\n\nthat's the whole thing.",
    rate: [3.6, 2.6],
    sizes: FAST,
  },

  // The tag fires after ~900ms of no growth, which is how the adapter decides
  // a stream is over — and, conveniently, exactly the beat a finished thought
  // needs before something switches away from it.
  { kind: "gap", dur: 0.95 },
  { kind: "end", hold: 1.2 },

  // One card, and the tag that ends its stream is what turns the name into the
  // address. There is nothing after it to switch to.
  {
    kind: "stream",
    id: "slide-cta",
    text: "music to my ai",
    rate: [3.0, 3.0],
    sizes: TIGHT,
  },
  { kind: "gap", dur: 0.9 },
  { kind: "end", hold: 3.9 },
];

/* ----------------------------------------------------------------- builder */

export interface TimedChunk {
  readonly i: number;
  /** Seconds from the top of the film, on the frame grid. */
  readonly t: number;
  readonly block: string;
  readonly text: string;
  readonly chars: number;
  readonly endsSentence: boolean;
  readonly instrument: string;
  /** Which Scene this chunk belongs to. Scene 0 is the reply; 1+ are slides. */
  readonly scene: number;
  /** Characters of that Scene's text revealed once this chunk has landed. */
  readonly revealed: number;
}

export interface PromptEvent {
  readonly t: number;
  readonly text: string;
  readonly cps: number;
  readonly dur: number;
}

export interface AuditionEvent {
  readonly t: number;
  readonly instrument: string;
}

export interface EndEvent {
  readonly t: number;
  readonly instrument: string;
  /** Nth stream end in the film. Slides are numbered by this. */
  readonly index: number;
}

export interface VolumeEvent {
  readonly t: number;
  /** What the master gain becomes: the slider, or zero while muted. */
  readonly to: number;
  readonly slider: number;
  readonly muted: boolean;
  /**
   * How long the move takes. A keystroke is instant; a slider is a drag, and
   * setVolume gets called all the way down it. The knob on screen and the gain
   * in the soundtrack read this same number, so the picture cannot show a drag
   * the audio did not make.
   */
  readonly ramp: number;
}

export interface CueEvent {
  readonly t: number;
  readonly cue: Cue;
}

export interface BlockSpan {
  readonly id: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly scene: number;
  /** Where this block's text starts inside its Scene's full text. */
  readonly offset: number;
}

/**
 * One stream from first Chunk to the tag that ends it. The reply is Scene 0;
 * every slide after it is its own Scene, which is why the tag doubles as the
 * slide switcher — it is not an effect laid over the music, it is the music.
 */
export interface Scene {
  readonly index: number;
  readonly start: number;
  /** When the tag fires. */
  readonly endAt: number;
  /** When the next Scene starts. */
  readonly until: number;
  readonly text: string;
  readonly blocks: readonly BlockSpan[];
}

export interface Timeline {
  readonly chunks: readonly TimedChunk[];
  readonly prompt: PromptEvent;
  readonly ends: readonly EndEvent[];
  readonly auditions: readonly AuditionEvent[];
  readonly volume: readonly VolumeEvent[];
  readonly cues: readonly CueEvent[];
  readonly blocks: readonly BlockSpan[];
  readonly scenes: readonly Scene[];
  readonly duration: number;
}

/**
 * Split on word boundaries into pieces of roughly the cycled target size,
 * keeping every character so the pieces concatenate back to the input.
 */
function chunkText(
  text: string,
  sizes: readonly number[],
  seed: number,
  mode: "word" | "char" = "word",
): string[] {
  if (mode === "char") {
    const out: string[] = [];
    let at = 0;
    let i = seed;
    while (at < text.length) {
      const size = sizes[i % sizes.length] ?? 6;
      out.push(text.slice(at, at + size));
      at += size;
      i++;
    }
    return out;
  }
  const tokens = text.match(/\s+|\S+/g) ?? [];
  const out: string[] = [];
  let buf = "";
  let i = seed;
  for (const token of tokens) {
    buf += token;
    const target = sizes[i % sizes.length] ?? 14;
    if (/\S/.test(token) && buf.trim().length >= target) {
      out.push(buf);
      buf = "";
      i++;
    }
  }
  if (buf) out.push(buf);
  return out;
}

const lerp = (a: number, b: number, p: number): number => a + (b - a) * p;

let cached: Timeline | undefined;

export function buildTimeline(): Timeline {
  if (cached) return cached;

  const chunks: TimedChunk[] = [];
  const ends: EndEvent[] = [];
  const auditions: AuditionEvent[] = [];
  const volume: VolumeEvent[] = [
    { t: 0, to: VOLUME, slider: VOLUME, muted: false, ramp: 0 },
  ];
  let slider = VOLUME;
  let isMuted = false;
  const cues: CueEvent[] = [];
  const blocks: BlockSpan[] = [];
  const scenes: Scene[] = [];
  let prompt: PromptEvent | undefined;

  let t = 0;
  let instrument = "kalimba";
  let seed = 0;
  let scene = 0;
  let sceneText = "";
  let sceneStart: number | undefined;

  for (const block of SCRIPT) {
    if (block.kind === "gap") {
      t = q(t + block.dur);
      continue;
    }

    if (block.kind === "prompt") {
      const dur = q(block.text.length / block.cps);
      prompt = { t: q(t), text: block.text, cps: block.cps, dur };
      t = q(t + dur);
      continue;
    }

    if (block.kind === "volume") {
      if (block.via === "slider") slider = block.to;
      else isMuted = block.to === 0;
      volume.push({
        t: q(t),
        to: isMuted ? 0 : slider,
        slider,
        muted: isMuted,
        ramp: block.via === "slider" ? 0.42 : 0.06,
      });
      if (block.cue) cues.push({ t: q(t), cue: block.cue });
      continue;
    }

    if (block.kind === "audition") {
      instrument = block.instrument;
      auditions.push({ t: q(t), instrument: block.instrument });
      t = q(t + block.hold);
      continue;
    }

    if (block.kind === "end") {
      ends.push({ t: q(t), instrument, index: ends.length });
      scenes.push({
        index: scene,
        start: sceneStart ?? q(t),
        endAt: q(t),
        until: q(t + block.hold),
        text: sceneText,
        blocks: blocks.filter((b) => b.scene === scene),
      });
      scene += 1;
      sceneText = "";
      sceneStart = undefined;
      t = q(t + block.hold);
      continue;
    }

    const start = q(t);
    const offset = sceneText.length;
    sceneStart ??= start;
    sceneText += block.text;
    if (block.kind === "stream") {
      if (block.instrument && block.instrument !== instrument) {
        instrument = block.instrument;
        auditions.push({ t: start, instrument });
      }
      if (block.cue) cues.push({ t: start, cue: block.cue });
    }

    const pieces = chunkText(block.text, block.sizes ?? PROSE, seed, block.mode);
    seed += pieces.length;

    let revealed = offset;
    pieces.forEach((piece, k) => {
      revealed += piece.length;
      chunks.push({
        i: chunks.length,
        t: q(t),
        block: block.id,
        text: piece,
        chars: piece.length,
        endsSentence: /[.!?]\s*$/.test(piece),
        instrument,
        scene,
        revealed,
      });
      const p = pieces.length < 2 ? 1 : k / (pieces.length - 1);
      t = q(t + 1 / lerp(block.rate[0], block.rate[1], p));
    });

    blocks.push({
      id: block.id,
      start,
      end: q(t),
      text: block.text,
      scene,
      offset,
    });
  }

  if (!prompt) throw new Error("the script has no prompt");

  cached = {
    chunks,
    prompt,
    ends,
    auditions,
    volume,
    cues,
    blocks,
    scenes,
    duration: q(t),
  };
  return cached;
}

/* --------------------------------------------------------------- selectors */

/** The last Chunk to have landed at time `t`, if any. */
export function chunkAt(
  timeline: Timeline,
  t: number,
  scene?: number,
): TimedChunk | undefined {
  let found: TimedChunk | undefined;
  for (const chunk of timeline.chunks) {
    if (chunk.t > t + 1e-6) break;
    if (scene === undefined || chunk.scene === scene) found = chunk;
  }
  return found;
}

/** Everything a Scene has revealed at time `t`. */
export function textAt(timeline: Timeline, scene: number, t: number): string {
  const s = timeline.scenes[scene];
  if (!s) return "";
  const chunk = chunkAt(timeline, t, scene);
  return chunk ? s.text.slice(0, chunk.revealed) : "";
}

/** The Scene showing at time `t`. */
export function sceneAt(timeline: Timeline, t: number): Scene | undefined {
  return (
    timeline.scenes.find((s) => t >= s.start && t < s.until) ??
    (t < (timeline.scenes[0]?.start ?? 0) ? timeline.scenes[0] : undefined)
  );
}

/** The state of the popup's two level controls at time `t`. */
export function levelAt(timeline: Timeline, t: number): VolumeEvent {
  let current = timeline.volume[0]!;
  for (const move of timeline.volume) if (move.t <= t + 1e-6) current = move;
  return current;
}

/** Where the slider knob is mid-drag, not just where it ends up. */
export function sliderAt(timeline: Timeline, t: number): number {
  let from = timeline.volume[0]!.slider;
  for (const move of timeline.volume) {
    if (move.t > t + 1e-6) break;
    if (move.ramp === 0 || t >= move.t + move.ramp) {
      from = move.slider;
      continue;
    }
    const p = (t - move.t) / move.ramp;
    return from + (move.slider - from) * p * p * (3 - 2 * p);
  }
  return from;
}

/** Which group of controls the film is working at time `t`. */
export type Focus = "voices" | "volume" | "sites" | "mute";

export function focusAt(timeline: Timeline, t: number): Focus | undefined {
  const OF: Partial<Record<Cue, Focus>> = {
    "popup-in": "voices",
    slider: "volume",
    sites: "sites",
    "mute-on": "mute",
  };
  let found: Focus | undefined;
  let at = -1;
  for (const event of timeline.cues) {
    if (event.t > t + 1e-6) break;
    const focus = OF[event.cue];
    if (focus) {
      found = focus;
      at = event.t;
    }
  }
  for (const pick of timeline.auditions) {
    if (pick.t > t + 1e-6) break;
    if (pick.t >= at) {
      found = "voices";
      at = pick.t;
    }
  }
  return found;
}

/** The Voice showing as picked at time `t`, and how long ago it was picked. */
export function pickAt(
  timeline: Timeline,
  t: number,
): { instrument: string; since: number } {
  let found = { instrument: "kalimba", since: Infinity };
  for (const pick of timeline.auditions) {
    if (pick.t > t + 1e-6) break;
    found = { instrument: pick.instrument, since: t - pick.t };
  }
  return found;
}

/** Whether a cue has fired by time `t`, and how long ago in seconds. */
export function since(timeline: Timeline, cue: Cue, t: number): number | undefined {
  const event = timeline.cues.find((c) => c.cue === cue);
  if (!event || t < event.t) return undefined;
  return t - event.t;
}
