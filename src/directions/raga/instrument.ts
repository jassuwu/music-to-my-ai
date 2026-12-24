import type { Gesture, Instrument, Note } from "../../core/types";
import { Room } from "../../dsp/room";
import { clamp, db, hz, pole } from "../../dsp/util";
import { rng, type Rng } from "../../music/rng";
import { Body } from "./body";
import { BAJ, CHIKARI, CHIKARI_HIGH, JOR, KHARAJ, OPEN, TARAF } from "./composer";
import { RAGAS, tune } from "./ragas";
import { PluckedString } from "./string";

/**
 * Something between a surbahar and a veena: two strings to play on, two low
 * open ones, two to touch on the side, and under them a row of sympathetic
 * strings tuned to the raga of the hour. Nobody plays those. The bridge shakes
 * them, and whichever share a partial with the note that was struck ring on.
 * That is all the space there is, give or take a small room.
 */
const STRINGS = 6;
const PLAYERS = 5;
const STEP = 64;
const QUEUE = 160;

/** What the raga leaves under the bridge, from the low Pa to the high third. */
const SYMPATHETIC = 13;

export interface Voicing {
  /** Level of a note at vel 1, dB. */
  readonly loud: number;
  /** dB between vel 0 and vel 1. */
  readonly range: number;
  /** How softly a note may be struck before it stops rolling on the bridge. */
  readonly glow: number;
  /** How many times that once it has rung a while, and how long a while is, s. */
  readonly shut: number;
  readonly over: number;
  /** Seconds a string struck and left keeps its top, at 2.5 kHz. */
  readonly shine: number;
  /** How hard the bridge shakes the taraf, and how loud they are. */
  readonly shake: number;
  readonly halo: number;
  /** Above this the wood says little, Hz. */
  readonly top: number;
  readonly wetNear: number;
  readonly wetFar: number;
  /** dB down in the next room. */
  readonly far: number;
  /** The tick of the plectrum. */
  readonly tick: number;
  /** What gets past the wood untouched. */
  readonly plain: number;
  /** Where the string is plucked, as a share of its length from the bridge. */
  readonly spot: number;
  /** How blunt the plectrum is at vel 0, and how much sharper at vel 1, Hz. */
  readonly blunt: number;
  readonly sharp: number;
}

export const VOICING: Voicing = {
  loud: 8.9, range: 24, glow: 0.005, shut: 25, over: 0.2, shine: 1.4, shake: 0.0035, halo: 0.9, top: 5200, wetNear: 0.16, wetFar: 0.42, far: 8,
  tick: 0.02, plain: 0.08, spot: 0.18, blunt: 1100, sharp: 2600,
};

const ease = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (6 * x - 15) + 10));

/** Where the left hand is, and where it's going. */
class Hand {
  start = 0;
  base = 60;
  from = 0;
  grace = 0;
  glide = 0;
  readonly to = new Float64Array(3);
  readonly when = new Float64Array(3);
  readonly take = new Float64Array(3);
  pulls = 0;
  fired = 0;
  under = 0;
  over = 0;
  rate = 0;
  size = 0;
  /** Nothing left to do: every bend is over and nothing swings. */
  still = true;
  /** MIDI, as of the last `move`. Kept in an array because a number handed back from a call is an allocation. */
  readonly now = new Float64Array(1);

  /** `frames` after the stroke. */
  move(frames: number, rate: number): void {
    const t = frames / rate;
    let p = this.base;
    let moving = this.from !== 0 && t < this.grace + this.glide;
    if (this.from !== 0) p += this.from * (1 - ease((t - this.grace) / Math.max(0.01, this.glide)));
    let was = 0;
    let moved = 0;
    for (let k = 0; k < this.pulls; k++) {
      const x = ease((t - this.when[k]!) / Math.max(0.01, this.take[k]!));
      p += (this.to[k]! - was) * x;
      was = this.to[k]!;
      if (k === 0) moved = x;
      if (x < 1) moving = true;
    }
    // The first pull ends the swing.
    if (this.rate > 0 && moved < 1) {
      moving = true;
      const t0 = (this.from !== 0 ? this.grace + this.glide : 0) + 0.14;
      if (t > t0) {
        const grow = Math.min(1, (t - t0) / 0.35) * (1 - moved);
        // Starts on the note, whatever the two depths are.
        const lean = this.under / (this.under + this.over);
        const x = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.rate * (t - t0) + Math.acos(1 - 2 * lean));
        p += (grow * (x * (this.under + this.over) - this.under)) / 100;
      }
    }
    this.now[0] = p;
    this.still = !moving && this.fired >= this.pulls;
  }
}

class Player {
  stream = "";
  readonly strings: PluckedString[] = [];
  readonly awake = new Uint8Array(STRINGS);
  readonly freq = new Float64Array(STRINGS).fill(110);
  readonly hands = [new Hand(), new Hand()];
  readonly bus = new Float32Array(STEP);
  near = 1;
  nearTo = 1;
  pan = 0;
  panTo = 0;
  /** What near and pan come to: gain, left, right, darkness, room. Worked out only when they move. */
  readonly mix = new Float64Array(5);
  settled = false;
  z1 = 0;
  z2 = 0;
  /** The plectrum's own noise. */
  tick = 0;
  tickLp = 0;
  tickBp = 0;
  last = 0;

  constructor(rate: number, { glow, shut, over }: Voicing) {
    for (let i = 0; i < STRINGS; i++) {
      const s = new PluckedString(rate);
      const g = i >= CHIKARI ? glow * 2 : glow;
      s.shape(g, g * shut, over);
      this.strings.push(s);
    }
  }
}

export class RagaInstrument implements Instrument {
  private readonly players: Player[] = [];
  private readonly taraf: PluckedString[] = [];
  private readonly tarafL = new Float64Array(SYMPATHETIC);
  private readonly tarafR = new Float64Array(SYMPATHETIC);
  private readonly tarafAt = new Float64Array(SYMPATHETIC).fill(60);
  private readonly tarafAwake = new Uint8Array(SYMPATHETIC);
  private readonly queue: (Note | null)[] = new Array<Note | null>(QUEUE).fill(null);
  private readonly due = new Float64Array(QUEUE);
  private waiting = 0;
  private frame = 0;
  private raga = -1;
  private sa = 0;
  /** Frames until the taraf may be retuned: they're being hushed first. */
  private hush = 0;
  private tuned = false;

  private readonly drive = new Float32Array(STEP);
  private readonly one = new Float32Array(STEP);
  private readonly bl = new Float32Array(STEP);
  private readonly br = new Float32Array(STEP);
  private readonly wl = new Float32Array(STEP);
  private readonly wr = new Float32Array(STEP);
  private readonly tl = new Float32Array(STEP);
  private readonly tr = new Float32Array(STEP);
  /** Rendered but not asked for yet, when a block isn't a multiple of STEP. */
  private readonly outL = new Float32Array(STEP);
  private readonly outR = new Float32Array(STEP);
  private left = 0;
  private readonly bodyL: Body;
  private readonly bodyR: Body;
  private readonly room: Room;
  private readonly slow: number;
  private readonly loud: number;
  private readonly aTick: number;
  private readonly tickFall: number;
  private readonly r: Rng;

  constructor(private readonly rate: number, seed: number, readonly v: Voicing = VOICING) {
    for (let i = 0; i < PLAYERS; i++) this.players.push(new Player(rate, v));
    for (let i = 0; i < SYMPATHETIC; i++) {
      const s = new PluckedString(rate, v.shake);
      s.shape(v.glow * 0.6);
      this.taraf.push(s);
      // Laid out across the neck, low on one side and high on the other, never far.
      const th = (0.42 * (i % 2 ? 1 : -1) * (0.35 + (0.65 * i) / SYMPATHETIC) + 1) * (Math.PI / 4);
      this.tarafL[i] = Math.cos(th) * v.halo;
      this.tarafR[i] = Math.sin(th) * v.halo;
    }
    this.bodyL = new Body(rate, 0, v.plain, v.top);
    this.bodyR = new Body(rate, 1, v.plain, v.top);
    this.room = new Room(rate, { tail: 1.25, high: 0.28, low: 0.95, size: 0.9, gap: 0.011, cut: 170 });
    this.slow = pole(1.2, rate / STEP);
    this.loud = db(v.loud);
    this.aTick = pole(900, rate);
    this.tickFall = Math.pow(10, -3 / (0.022 * rate));
    this.r = rng(seed ^ 0x51ed27);
  }

  play(g: Gesture): void {
    if (g.type === "damp") {
      for (const p of this.players) {
        if (p.stream !== g.stream) continue;
        for (let i = 0; i < STRINGS; i++) {
          if (!p.awake[i]) continue;
          const t = Math.max(0.09, g.over * 1.2);
          p.strings[i]!.ring(t, t * 0.6, p.freq[i]!);
        }
        for (const h of p.hands) h.pulls = Math.min(h.pulls, h.fired);
        // Notes of its own that were on their way don't arrive.
        for (let q = 0; q < QUEUE; q++) {
          const n = this.queue[q];
          if (n && n.stream === g.stream && n.cause < g.cause) {
            this.queue[q] = null;
            this.waiting--;
          }
        }
        if (this.players.every((o) => o === p || o.stream === "" || this.frame - o.last > this.rate * 6)) {
          for (let i = 0; i < SYMPATHETIC; i++) {
            const t = Math.max(0.12, g.over * 1.6);
            this.taraf[i]!.ring(t, t * 0.5, hz(this.tarafAt[i]!));
          }
          this.tuned = false;
        }
      }
      return;
    }
    for (let q = 0; q < QUEUE; q++) {
      if (this.queue[q]) continue;
      this.queue[q] = g;
      this.due[q] = Math.round(g.at * this.rate);
      this.waiting++;
      return;
    }
  }

  private player(stream: string): Player {
    let quiet = this.players[0]!;
    for (const p of this.players) {
      if (p.stream === stream) return p;
      if (p.stream === "" || p.last < quiet.last) quiet = p;
      if (p.stream === "") break;
    }
    quiet.stream = stream;
    quiet.settled = false;
    quiet.nearTo = -1;
    return quiet;
  }

  /** Every string under the bridge gets a note of this raga. */
  private retune(): void {
    const r = RAGAS[this.raga]!;
    let i = 0;
    for (let p = -5; p <= 28 && i < SYMPATHETIC; p++) {
      const pc = ((p % 12) + 12) % 12;
      if (!r.upTo.has(pc) && !r.downTo.has(pc)) continue;
      const s = this.taraf[i]!;
      this.tarafAt[i] = this.sa + tune(r, p);
      const f = hz(this.tarafAt[i]!);
      s.still();
      s.tune(f, true);
      s.ring(5.2, 1.9, f, true);
      i++;
    }
    this.tuned = true;
  }

  private fire(n: Note): void {
    const h = n.hint ?? {};
    const raga = h.raga ?? 0;
    const sa = h.sa ?? 51;
    if (raga !== this.raga || sa !== this.sa) {
      const first = this.raga < 0;
      this.raga = raga;
      this.sa = sa;
      if (first) this.retune();
      else {
        this.hush = Math.floor(0.045 * this.rate);
        for (let i = 0; i < SYMPATHETIC; i++) this.taraf[i]!.ring(0.05, 0.03, hz(this.tarafAt[i]!));
      }
    } else if (!this.tuned && this.hush <= 0) {
      for (let i = 0; i < SYMPATHETIC; i++) this.taraf[i]!.ring(5.2, 1.9, hz(this.tarafAt[i]!));
      this.tuned = true;
    }

    const p = this.player(n.stream);
    p.last = this.frame;
    if (p.nearTo < 0) {
      p.near = n.near;
      p.pan = n.pan;
    }
    p.nearTo = n.near;
    if (n.role === "lead") p.panTo = n.pan;
    if (p.nearTo !== p.near || p.panTo !== p.pan) p.settled = false;

    const string = h.string ?? BAJ;
    const vel = clamp(n.vel, 0, 1);
    const f = hz(n.midi);
    const cover = h.cover ?? 0;
    // Pulled a given angle, a longer string moves further.
    const mute = h.mute ?? 0;
    // A stopped string has lost its top, and needs a little more to stay in the room.
    const size = db((mute > 0 ? 2.4 : 0) - this.v.range * (1 - vel)) * (this.rate / f / 300);
    const soft = (this.v.blunt + this.v.sharp * vel * vel) * (1 - 0.45 * cover);

    if (string >= TARAF) {
      if (this.hush > 0) return;
      let best = 0;
      for (let i = 1; i < SYMPATHETIC; i++) {
        if (Math.abs(this.tarafAt[i]! - n.midi) < Math.abs(this.tarafAt[best]! - n.midi)) best = i;
      }
      const tf = hz(this.tarafAt[best]!);
      // A thumbnail, not a plectrum, and they're quieter than they look.
      this.taraf[best]!.pluck(size * 0.5 * db(-this.v.far * (1 - n.near)), 0.19, soft * 0.8, 0.5, tf);
      this.tarafAwake[best] = 1;
      return;
    }

    const s = p.strings[string]!;
    const asleep = !p.awake[string];
    p.awake[string] = 1;
    p.freq[string] = f;
    const spot = this.v.spot * (0.88 + this.r() * 0.24) * (1 + 0.6 * cover) + (string >= CHIKARI ? 0.03 : 0);

    if (string === BAJ || string === JOR) {
      const hand = p.hands[string]!;
      const other = 1 - string;
      if (n.role === "lead") {
        // One line. What the other string was saying makes way for it.
        p.hands[other]!.pulls = p.hands[other]!.fired;
        if (p.awake[other]) p.strings[other]!.ring(0.7, 0.4, p.freq[other]!);
      }
      if (h.pull && !asleep) {
        // The finger moves and the string goes with it, with a little of the finger in it.
        hand.move(this.frame - hand.start, this.rate);
        const here = hand.now[0]!;
        hand.base = n.midi;
        hand.from = here - n.midi;
        hand.grace = 0;
        hand.glide = h.glide ?? 0.1;
        hand.start = this.frame;
        hand.pulls = hand.fired = 0;
        hand.rate = 0;
        hand.still = false;
        s.pluck(size * 0.42, spot * 1.6, soft * 0.6, 1, f);
        return;
      }
      hand.start = this.frame;
      hand.base = n.midi;
      hand.from = h.from ?? 0;
      hand.grace = h.grace ?? 0;
      hand.glide = h.glide ?? 0;
      hand.pulls = hand.fired = 0;
      hand.size = size;
      for (let k = 0; k < 3; k++) {
        const to = k === 0 ? h.to0 : k === 1 ? h.to1 : h.to2;
        if (to === undefined) break;
        hand.to[k] = to;
        hand.when[k] = (k === 0 ? h.at0 : k === 1 ? h.at1 : h.at2) ?? 0.3;
        hand.take[k] = (k === 0 ? h.for0 : k === 1 ? h.for1 : h.for2) ?? 0.1;
        hand.pulls = k + 1;
      }
      hand.under = h.under ?? 0;
      hand.over = h.over ?? 0;
      hand.rate = h.rate ?? 0;
      hand.move(0, this.rate);
      hand.still = false;
      s.tune(hz(hand.now[0]!), asleep);
    } else s.tune(f, asleep);

    if (mute > 0) {
      const t = mute > 0.9 ? 0.15 : 0.62 - 0.42 * mute;
      s.ring(t, t * 0.45, f, asleep);
    } else {
      const open = string === KHARAJ || string === OPEN;
      const side = string === CHIKARI || string === CHIKARI_HIGH;
      s.ring(open ? 5 : side ? 4.5 : 6.5, this.v.shine * (open ? 0.85 : side ? 0.58 : 1) * (1 - 0.35 * cover), f, asleep);
    }
    s.pluck(size, spot, mute > 0 ? soft * 0.55 : soft, 0.22, f);
    p.tick = this.v.tick * size * (300 / (this.rate / f)) * (1 - 0.8 * cover) * (mute > 0 ? 1.7 : 1) * (string === BAJ || string === JOR ? 1 : 0.4);
  }

  render(l: Float32Array, r: Float32Array, n: number): void {
    let s = 0;
    while (s < n) {
      if (this.left === 0) {
        this.block();
        this.left = STEP;
      }
      const take = Math.min(n - s, this.left);
      const at = STEP - this.left;
      for (let i = 0; i < take; i++) {
        l[s + i] = l[s + i]! + this.outL[at + i]!;
        r[s + i] = r[s + i]! + this.outR[at + i]!;
      }
      this.left -= take;
      s += take;
    }
  }

  /** Moves a player's chair a little towards where it should be. */
  private place(p: Player): void {
    const { v, rate, slow } = this;
    p.near += (p.nearTo - p.near) * slow;
    p.pan += (p.panTo - p.pan) * slow;
    if (Math.abs(p.nearTo - p.near) + Math.abs(p.panTo - p.pan) < 1e-3) {
      p.near = p.nearTo;
      p.pan = p.panTo;
      p.settled = true;
    }
    const near = clamp(p.near, 0, 1);
    const th = (clamp(p.pan, -1, 1) * 0.62 + 1) * (Math.PI / 4);
    p.mix[0] = db(-v.far * (1 - near));
    p.mix[1] = Math.cos(th) * Math.SQRT2;
    p.mix[2] = Math.sin(th) * Math.SQRT2;
    p.mix[3] = pole(950 * Math.pow(17, near), rate);
    p.mix[4] = v.wetFar + (v.wetNear - v.wetFar) * near;
  }

  private block(): void {
    const { rate, v, drive, one, bl, br, wl, wr, tl, tr, outL, outR } = this;
    const end = this.frame + STEP;
    if (this.waiting > 0) {
      for (let q = 0; q < QUEUE; q++) {
        const n = this.queue[q];
        if (n && this.due[q]! < end) {
          this.queue[q] = null;
          this.waiting--;
          this.fire(n);
        }
      }
    }
    if (this.hush > 0) {
      this.hush -= STEP;
      if (this.hush <= 0) this.retune();
    }
    if (this.silent) {
      // Most of a working day.
      outL.fill(0);
      outR.fill(0);
      this.frame = end;
      return;
    }
    drive.fill(0);
    bl.fill(0);
    br.fill(0);
    wl.fill(0);
    wr.fill(0);

    for (let k = 0; k < PLAYERS; k++) {
      const p = this.players[k]!;
      if (p.stream === "") continue;
      const { bus } = p;
      let alive = p.tick > 1e-6;
      bus.fill(0);
      for (let i = 0; i < STRINGS; i++) {
        if (!p.awake[i]) continue;
        const s = p.strings[i]!;
        if (i <= JOR) {
          const h = p.hands[i]!;
          const t = (this.frame - h.start) / rate;
          if (h.fired < h.pulls && t >= h.when[h.fired]!) {
            // Quick ones are hammered on and need a little help to speak.
            const quick = h.take[h.fired]! < 0.06;
            const f = hz(h.base + h.to[h.fired]!);
            s.pluck(h.size * (quick ? 0.4 : 0.12), 0.24, quick ? 1800 : 900, 1, f);
            h.fired++;
          }
          if (!h.still) {
            h.move(this.frame - h.start, rate);
            const f = hz(h.now[0]!);
            p.freq[i] = f;
            s.tune(f);
          }
        }
        s.render(bus, STEP);
        if (s.level < 2e-7 && !s.busy) {
          s.still();
          p.awake[i] = 0;
        } else alive = true;
      }
      if (!alive) {
        if (this.frame - p.last > rate * 2) p.stream = "";
        continue;
      }
      if (p.tick > 1e-6) {
        for (let s = 0; s < STEP; s++) {
          const w = (this.r() * 2 - 1) * p.tick;
          p.tick *= this.tickFall;
          p.tickLp += (w - p.tickLp) * this.aTick;
          p.tickBp += (p.tickLp - p.tickBp) * this.aTick * 0.35;
          bus[s] = bus[s]! + (p.tickLp - p.tickBp) * 3;
        }
      }
      if (!p.settled) this.place(p);
      const { mix } = p;
      const gain = mix[0]!;
      const gl = mix[1]!;
      const gr = mix[2]!;
      const a = mix[3]!;
      const wet = mix[4]!;
      let { z1, z2 } = p;
      for (let s = 0; s < STEP; s++) {
        z1 += (bus[s]! * gain - z1) * a;
        z2 += (z1 - z2) * a;
        drive[s] = drive[s]! + z2;
        bl[s] = bl[s]! + z2 * gl;
        br[s] = br[s]! + z2 * gr;
        wl[s] = wl[s]! + z2 * gl * wet;
        wr[s] = wr[s]! + z2 * gr * wet;
      }
      p.z1 = z1;
      p.z2 = z2;
    }

    if (this.raga >= 0) {
      tl.fill(0);
      tr.fill(0);
      let shaking = 0;
      for (let s = 0; s < STEP; s++) shaking = Math.max(shaking, Math.abs(drive[s]!));
      for (let i = 0; i < SYMPATHETIC; i++) {
        const t = this.taraf[i]!;
        if (shaking > 1e-6) this.tarafAwake[i] = 1;
        if (!this.tarafAwake[i]) continue;
        one.fill(0);
        t.render(one, STEP, drive);
        if (t.level < 2e-7 && shaking <= 1e-6) {
          t.still();
          this.tarafAwake[i] = 0;
        }
        const gl = this.tarafL[i]!;
        const gr = this.tarafR[i]!;
        for (let s = 0; s < STEP; s++) {
          const x = one[s]!;
          tl[s] = tl[s]! + x * gl;
          tr[s] = tr[s]! + x * gr;
        }
      }
      for (let s = 0; s < STEP; s++) {
        const x = tl[s]!;
        const y = tr[s]!;
        bl[s] = bl[s]! + x;
        br[s] = br[s]! + y;
        wl[s] = wl[s]! + x * 0.35;
        wr[s] = wr[s]! + y * 0.35;
      }
    }

    this.bodyL.render(bl, STEP);
    this.bodyR.render(br, STEP);
    outL.set(bl);
    outR.set(br);
    this.room.render(wl, wr, outL, outR, STEP);
    const g = this.loud;
    for (let s = 0; s < STEP; s++) {
      outL[s] = outL[s]! * g;
      outR[s] = outR[s]! * g;
    }
    this.frame = end;
  }

  get silent(): boolean {
    if (this.waiting > 0 || this.room.level > 1e-10) return false;
    for (const p of this.players) for (let i = 0; i < STRINGS; i++) if (p.awake[i]) return false;
    for (let i = 0; i < SYMPATHETIC; i++) if (this.tarafAwake[i]) return false;
    return true;
  }
}
