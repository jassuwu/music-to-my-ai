import {
  ACESFilmicToneMapping, AdditiveBlending, BufferAttribute, BufferGeometry, Color, DirectionalLight, Euler, FogExp2, Group, Mesh, PerspectiveCamera, PlaneGeometry, PointLight, Points, Scene,
  ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderer, type Texture,
} from "three";
import type { Gesture, Note } from "../../src/core/types";
import { INSTRUMENTS } from "./instruments";
import { Kit, Spring, V, type Rig } from "./kit";
import { light } from "./light";

/**
 * An empty room with the reply in the middle of it. The words are the lamp. An
 * instrument is here from its first note until a moment after its last, and
 * every move it makes is a note the engine wrote, at the time you hear it.
 */

/** How long one stays after it's gone quiet, seconds. Long enough to sit out a short rest, and something that rings gets to ring. */
const STAYS: Record<string, number> = { harp: 1.5, timpani: 1.9, cymbal: 2.6, glock: 1.5, kalimba: 1.6, piano: 1.8, "acoustic-guitar": 1.6, bass: 1.6, sitar: 1.8 };
/**
 * How many of each there are, waiting. There's one in the room for every part
 * you can hear and no more, and this is the most parts each ever gets.
 */
const PARTS: Record<string, number> = { violins: 5, violas: 3, celli: 3, basses: 2, horn: 3, trumpet: 2, trombone: 3, clarinet: 2, flute: 2, oboe: 2 };
/** Where they like to be: which side, how high, how far back. The same side you hear them on. */
const HOME: Record<string, readonly [number, number, number]> = {
  violins: [-0.6, 0.1, 0], violas: [0.45, 0.15, -0.5], celli: [0.6, -0.25, 0.1], basses: [0.8, -0.2, -1.8],
  flute: [-0.35, 0.7, 0.3], oboe: [0.4, 0.7, 0.2], clarinet: [-0.5, 0.6, -0.4], bassoon: [0.6, 0.45, -1],
  horn: [-0.7, 0.55, -1.8], trumpet: [0.6, 0.75, -1], trombone: [0.6, 0.35, -2], tuba: [0.75, 0.4, -2.6],
  harp: [-0.75, -0.3, -1], timpani: [-0.45, -0.75, -0.8], cymbal: [0.6, 0.8, -1.4], glock: [-0.4, -0.75, 0.2],
};
/** How each hangs in the air, facing you: tipped back, turned, leaning. */
const POSE: Record<string, readonly [number, number, number]> = {
  violins: [-0.25, 0.35, -0.55], violas: [-0.22, -0.3, 0.45], celli: [-0.08, -0.32, 0.12], basses: [-0.05, -0.35, 0.08],
  flute: [0.1, 0.2, 1.25], oboe: [-0.35, -0.2, 0.45], clarinet: [-0.35, 0.2, -0.5], bassoon: [-0.1, -0.35, 0.35],
  horn: [0, 0.35, 0.1], trumpet: [0.05, -0.75, 0.16], trombone: [0.1, -0.6, 0.14], tuba: [-0.05, -0.3, 0.12],
  harp: [0.02, 0.5, -0.06], timpani: [0.5, 0.2, 0], cymbal: [0.35, 0.1, 0.12], glock: [0.75, 0.25, 0.1],
};

/** In the order they tend to come in. */
export const EVERYONE = ["violins", "violas", "celli", "basses", "flute", "harp", "oboe", "horn", "clarinet", "trumpet", "trombone", "timpani", "cymbal", "bassoon", "tuba", "glock"];

const LAMP = new Color(0xf0ffd0);

class Flyer {
  readonly out = new Group();
  readonly turn = new Group();
  readonly at = V(0, 0);
  readonly v = V(0, 0);
  readonly to = V(0, 0);
  here = false;
  /** 0 gone, 1 here, and a bit over on the way. */
  readonly size = new Spring(0, 0, 330, 21);
  readonly nod = new Spring(0, 0, 90, 9);
  readonly spin = new Spring(0, 0, 60, 11);
  lit = 0;
  lead = 0;
  leads = false;
  /** Held notes it has going, and when the last short one was. */
  line = -1;
  until = -Infinity;
  last = -Infinity;
  moves = 0;
  readonly seed = Math.random() * 100;
  private gone = 0;

  constructor(readonly who: string, readonly rig: Rig, readonly kit: Kit) {
    this.turn.add(rig.body);
    this.out.add(this.turn);
    this.out.visible = false;
  }

  come(): void {
    this.here = true;
    this.gone = 0;
    this.size.to = 1;
    this.out.visible = true;
    // It turns as it arrives, and has stopped by the time you've seen it.
    this.spin.x = (this.seed % 2 < 1 ? -1 : 1) * 2.2;
    this.spin.v = 0;
  }
  go(): void {
    this.here = false;
    this.gone = 0.001;
    this.leads = false;
    this.rig.rest?.();
  }
  step(dt: number, t: number): void {
    if (this.gone > 0) {
      // Out: a breath in, then nothing.
      this.gone += dt;
      const k = this.gone / 0.3;
      const s = k < 0.35 ? 1 + 0.16 * Math.sin((k / 0.35) * Math.PI * 0.5) : Math.max(0, 1.16 * (1 - Math.pow((k - 0.35) / 0.65, 2)));
      this.size.x = s * Math.min(1, this.size.x || 1);
      this.spin.x += dt * 7 * k;
      if (k >= 1) {
        this.gone = 0;
        this.size.x = this.size.to = this.size.v = 0;
        this.out.visible = false;
      }
    } else this.size.step(dt);
    if (!this.out.visible) return;
    this.rig.step(dt, t);
  }
}

const dustShader = {
  vertexShader: `
    attribute float size; attribute float glow; attribute vec3 tint; varying float g; varying vec3 c; uniform float px; uniform vec3 lamp; uniform float lit;
    void main() {
      vec4 p = modelViewMatrix * vec4(position, 1.0);
      float near = 1.0 / (1.0 + 0.35 * dot(position - lamp, position - lamp));
      g = glow * (0.12 + 1.6 * near * lit); c = tint;
      gl_PointSize = size * px / -p.z;
      gl_Position = projectionMatrix * p;
    }`,
  fragmentShader: `
    varying float g; varying vec3 c;
    void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.2) * g; if (a < 0.003) discard; gl_FragColor = vec4(c * a, a); }`,
};

/** The most shadows the walls bother with. */
const SHADOWS = 20;

/**
 * The room: a floor, a far wall and two sides, bare, a good way off. Worked out
 * for each pixel instead of built, because then the light from the words can
 * fall on it, and the instruments can get in the way of it.
 */
const hallShader = {
  vertexShader: `varying vec2 p; void main() { p = position.xy; gl_Position = vec4(position.xy, 0.9999, 1.0); }`,
  fragmentShader: `
    varying vec2 p;
    uniform mat4 cam; uniform vec2 lens; uniform vec3 eye; uniform vec3 lamp; uniform vec3 tint;
    uniform float lit; uniform float up; uniform float wide; uniform float t; uniform vec4 who[${SHADOWS}]; uniform int many;
    const float FLOOR = -3.5; const float FAR = -15.0;
    float h(vec2 q) { q = fract(q * vec2(0.1031, 0.1130)); q += dot(q, q.yx + 33.33); return fract((q.x + q.y) * q.x); }
    float n(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 q) { return 0.5 * n(q) + 0.27 * n(q * 2.3 + 7.0) + 0.15 * n(q * 5.1 + 3.0) + 0.08 * n(q * 11.0); }
    float seam(float x, float every) { float d = abs(fract(x / every) - 0.5) * every; return smoothstep(0.0, 0.05, abs(d - every * 0.5)); }
    void main() {
      vec3 dir = normalize((cam * vec4(p * lens, -1.0, 0.0)).xyz);
      // The first of them the eye runs into.
      float far = (FAR - eye.z) / dir.z;
      float side = dir.x == 0.0 ? 1e5 : ((dir.x > 0.0 ? wide : -wide) - eye.x) / dir.x;
      float down = dir.y < 0.0 ? (FLOOR - eye.y) / dir.y : 1e5;
      float d = min(far, min(side, down));
      vec3 at = eye + dir * d;
      vec3 nor = d == far ? vec3(0, 0, 1) : d == side ? vec3(-sign(dir.x), 0, 0) : vec3(0, 1, 0);
      vec2 q = d == far ? at.xy : d == side ? at.zy : at.xz;
      bool under = d == down;
      // Cast in slabs, and not very evenly.
      float skin = 0.55 + 0.75 * fbm(q * 0.55) + 0.18 * fbm(q * vec2(0.6, 4.0));
      float joint = under ? 1.0 : min(seam(q.x + 0.9, 3.4), seam(q.y - FLOOR, 2.9));
      skin *= mix(0.55, 1.0, joint);

      // The words.
      vec3 to = lamp + vec3(0, 0, 1.6) - at; float r2 = dot(to, to);
      float word = pow(max(0.0, dot(nor, normalize(to))), 1.6) / pow(1.0 + 0.012 * r2, 2.0);
      float clear = 1.0;
      for (int i = 0; i < ${SHADOWS}; i++) {
        if (i >= many) break;
        vec3 c = who[i].xyz - at; float k = clamp(dot(c, to) / r2, 0.0, 1.0);
        clear *= mix(1.0, mix(0.12, 1.0, smoothstep(0.3, 1.2, length(c - to * k) / who[i].w)), step(0.02, k) * step(k, 0.98));
      }
      // One lamp a long way up, pointing at the middle of the floor.
      vec3 high = vec3(0.0, 13.0, -5.5); vec3 l = high - at; float cone = dot(normalize(l), vec3(0, 1, 0));
      float pool = smoothstep(0.955, 0.995, cone) * max(0.0, dot(nor, normalize(l)));
      float bounce = 0.02 * exp(-0.13 * length(at - vec3(0.0, FLOOR, -5.5)));
      vec3 c = skin * (vec3(1.0, 0.98, 0.86) * word * clear * (0.35 * lit * lit) + vec3(1.0, 0.93, 0.82) * (pool * 0.15 + bounce) * (0.2 + 0.8 * up));

      // Air. What you can see of the light on the way down, and round the words.
      vec3 mid = eye + dir * ((-5.5 - eye.z) / dir.z);
      float beam = exp(-pow(mid.x / (0.55 + 0.17 * (13.0 - mid.y)), 2.0) * 1.6) * smoothstep(-3.6, 6.0, mid.y);
      float haze = 0.5 + 0.9 * fbm(vec2(mid.x * 0.5 + t * 0.05, mid.y * 0.35 - t * 0.03));
      c += vec3(1.0, 0.93, 0.82) * 0.02 * beam * haze * (0.4 + 0.6 * up);
      vec3 al = lamp - eye; float off = length(al - dir * dot(al, dir));
      c += tint * 0.02 * lit * exp(-off * 0.95) * haze;
      c = pow(max(c, 0.0), vec3(1.0 / 2.2));
      c += (h(gl_FragCoord.xy + fract(t) * 61.0) - 0.5) / 160.0;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

const DUST = 240;
const PUFFS = 420;

export class Room {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(34, 1, 0.1, 60);
  private readonly env: Texture;
  private readonly pool: Flyer[] = [];
  private readonly lines = new Map<number, Flyer>();
  private waiting: Gesture[] = [];
  private readonly word = new PointLight(LAMP, 0, 0, 1.5);
  private readonly lamp = V(0, 0, 1);
  private readonly lampTo = V(0, 0, 1);
  private flash = 0;
  private lit = 0;
  private wake = 0;
  private readonly dust: { at: Float32Array; v: Float32Array; glow: Float32Array; size: Float32Array; tint: Float32Array; g: BufferGeometry; m: ShaderMaterial };
  private puff = 0;
  private readonly back: ShaderMaterial;
  private readonly shadows = Array.from({ length: SHADOWS }, () => new Vector4());
  /** The lamp up there. */
  private house = 0;
  private frame = 0;
  private then = 0;
  private clock = 0;
  private shown = true;
  /** Half the room you can see at nought, and half of that the words take. */
  private half = V(5, 3);
  private col = 2;
  private tall = false;
  private pull = new Spring(0, 0, 3, 3.4);
  /** How far off the camera is. */
  private eye = 10;
  private readonly ndc = new Vector2();
  /** What a note with no name on it is played by. */
  private solo = "";
  /** Nobody else leaves until then. They go one at a time. */
  private door = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly now: () => number, private readonly calm: () => boolean) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x050506);
    this.env = light(this.renderer);
    this.scene.fog = new FogExp2(0x050506, 0.05);
    const top = new DirectionalLight(0xffdcae, 1.5);
    top.position.set(1.5, 7, -4);
    this.scene.add(top, this.word);

    this.back = new ShaderMaterial({
      ...hallShader,
      uniforms: {
        cam: { value: this.camera.matrixWorld }, eye: { value: this.camera.position }, lamp: { value: this.lamp }, tint: { value: LAMP }, lens: { value: new Vector2() }, who: { value: this.shadows },
        many: { value: 0 }, lit: { value: 0 }, up: { value: 0 }, wide: { value: 8 }, t: { value: 0 },
      },
      depthWrite: false, depthTest: false,
    });
    const wall = new Mesh(new PlaneGeometry(2, 2), this.back);
    wall.frustumCulled = false;
    wall.renderOrder = -1;
    this.scene.add(wall);

    const n = DUST + PUFFS;
    const g = new BufferGeometry();
    const m = new ShaderMaterial({ ...dustShader, uniforms: { px: { value: 1 }, lamp: { value: this.lamp }, lit: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending });
    this.dust = { at: new Float32Array(n * 3), v: new Float32Array(n * 3), glow: new Float32Array(n), size: new Float32Array(n), tint: new Float32Array(n * 3).fill(1), g, m };
    for (let i = 0; i < DUST; i++) {
      this.dust.at.set([(Math.random() - 0.5) * 16, (Math.random() - 0.5) * 9, -6 + Math.random() * 9], i * 3);
      this.dust.v.set([(Math.random() - 0.5) * 0.07, 0.015 + Math.random() * 0.05, (Math.random() - 0.5) * 0.07], i * 3);
      this.dust.glow[i] = 0.25 + Math.random() * 0.5;
      this.dust.size[i] = 0.02 + Math.random() * 0.035;
      this.dust.tint.set([1, 0.96, 0.86], i * 3);
    }
    g.setAttribute("position", new BufferAttribute(this.dust.at, 3));
    g.setAttribute("glow", new BufferAttribute(this.dust.glow, 1));
    g.setAttribute("size", new BufferAttribute(this.dust.size, 1));
    g.setAttribute("tint", new BufferAttribute(this.dust.tint, 3));
    const points = new Points(g, m);
    points.frustumCulled = false;
    this.scene.add(points);
  }

  /** Everyone made before they're needed, one at a time, so nobody's entrance is late. */
  async ready(names: readonly string[], breathe: () => Promise<void>): Promise<void> {
    for (const who of names) {
      const make = this.tall ? 1 : PARTS[who] ?? 1;
      for (let i = this.pool.filter((f) => f.who === who).length; i < make; i++) {
        this.make(who);
        await breathe();
      }
    }
    this.warm();
  }

  /** The whole orchestra, or one of something. Made now, not on its first note. */
  cast(solo: string): void {
    this.solo = solo;
    if (!INSTRUMENTS[solo] || this.pool.some((f) => f.who === solo)) return;
    this.make(solo);
    this.warm();
  }

  /** Drawn once, too small to see, so the shaders are ready as well. */
  private warm(): void {
    const hid = this.pool.filter((f) => !f.out.visible);
    for (const f of hid) {
      f.out.visible = true;
      f.out.scale.setScalar(0.0001);
    }
    this.renderer.render(this.scene, this.camera);
    for (const f of hid) f.out.visible = false;
  }

  /** `words` is the column of text, in the canvas's own pixels. */
  fit(w: number, h: number, words: { width: number }): void {
    this.tall = w < h * 0.85;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.tall ? 2 : 1.75));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const y = Math.tan((this.camera.fov * Math.PI) / 360) * 10;
    this.half.set(y * this.camera.aspect, y, 0);
    this.col = (words.width / h) * y;
    (this.back.uniforms.lens!.value as Vector2).set((y / 10) * this.camera.aspect, y / 10);
    // The side walls are always just in sight, except on a phone, which hasn't the room.
    this.back.uniforms.wide!.value = Math.max(5.5, this.half.x * 1.62);
    this.dust.m.uniforms.px!.value = (h * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    for (const f of this.pool) if (f.here) this.seat(f, true);
    this.draw(0);
  }

  hear(list: readonly Gesture[]): void {
    this.waiting.push(...list);
    this.waiting.sort((a, b) => a.at - b.at);
    this.run();
  }

  /** A bit more text, and where it ended: -1 to 1 across and up. */
  say(x: number, y: number, weight: number): void {
    this.ndc.set(x, y);
    this.flash = Math.min(1.6, this.flash + 0.35 + 0.5 * weight);
    this.wake = 1;
    this.run();
  }
  /** Nobody's writing. */
  hushed(): void {
    this.wake = 0;
  }
  clear(): void {
    this.waiting = [];
    this.lines.clear();
    for (const f of this.pool) if (f.here) this.leave(f);
  }
  /** Not drawn when it isn't on the screen. */
  see(on: boolean): void {
    this.shown = on;
    if (on) this.run();
  }

  /* who's here */

  private make(who: string): Flyer {
    const kit = new Kit(this.env);
    const f = new Flyer(who, INSTRUMENTS[who]!(kit), kit);
    this.scene.add(f.out);
    this.pool.push(f);
    return f;
  }

  private find(who: string, line: number): Flyer | null {
    if (!INSTRUMENTS[who]) return null;
    const mine = this.pool.filter((f) => f.who === who);
    // One piano is one piano, whatever it's playing.
    if (who === this.solo) return mine[0] ?? this.make(who);
    const free = mine.filter((f) => f.line < 0);
    // Whoever's already here and has a hand free, then someone new, then whoever has been on the longest.
    const here = free.filter((f) => f.here).sort((a, b) => (line < 0 ? b.last - a.last : a.last - b.last));
    if (line < 0 && here[0]) return here[0];
    if (line >= 0 && here[0] && this.clock - here[0].last > 0.3) return here[0];
    const away = free.find((f) => !f.here);
    if (away) return away;
    // A phone hasn't the room for sections. One of each there.
    if (mine.length < (this.tall ? 1 : PARTS[who] ?? 1)) return this.make(who);
    return here[0] ?? mine.sort((a, b) => a.last - b.last)[0] ?? null;
  }

  /** `ago`: how late this is. Not nought when you've been in another tab. */
  private play(g: Gesture, ago: number): void {
    const at = this.clock - Math.max(0, ago);
    if (g.type === "damp") {
      for (const f of this.pool) if (f.here) {
        f.until = Math.min(f.until, at + g.over * 0.4);
        f.last = Math.min(f.last, at - 0.6);
        f.line = -1;
        f.rig.rest?.();
      }
      this.lines.clear();
      return;
    }
    const line = g.hint?.["line"] ?? -1;
    if (g.art === "lean") return;
    const was = line >= 0 ? this.lines.get(line) : undefined;
    const who = g.who ?? this.solo;
    if (was && (g.art === "off" || was.who !== who)) {
      was.line = -1;
      was.until = Math.min(was.until, at);
      was.rig.rest?.();
      this.lines.delete(line);
    }
    if (g.art === "off" || !who || (ago > 0.5 && at + g.hold < this.clock)) return;
    const f = was && was.who === who ? was : this.find(who, line);
    if (!f) return;
    if (!f.here) this.arrive(f);
    if (line >= 0) {
      if (f.line >= 0 && f.line !== line) this.lines.delete(f.line);
      f.line = line;
      this.lines.set(line, f);
      f.until = at + g.hold;
    }
    f.last = at;
    this.strike(f, g);
  }

  private strike(f: Flyer, g: Note): void {
    f.rig.hit({ midi: g.midi, vel: g.vel, hold: g.hold, art: g.art ?? "pluck" });
    f.lit = Math.max(f.lit, 0.45 + 0.75 * g.vel);
    f.nod.v += (0.5 + 1.1 * g.vel) * (g.midi % 2 < 1 ? 1 : -1);
    f.leads = g.role === "lead" || f.who === this.solo;
    if (f.leads && f.lead < 0.2) this.seat(f);
  }

  private arrive(f: Flyer): void {
    this.seat(f, true);
    f.at.copy(f.to);
    // Already moving, away from the words.
    f.v.set(Math.sign(f.to.x) * 0.9, 0.5, 0.6);
    f.come();
    this.dustUp(f, 16);
  }
  private leave(f: Flyer): void {
    if (f.line >= 0) this.lines.delete(f.line);
    f.line = -1;
    f.go();
    this.dustUp(f, 22);
  }

  /** Somewhere to be: near home, out of the way of the words, and not where someone else is. */
  private seat(f: Flyer, fresh = false): void {
    const [hx, hy, hz] = HOME[f.who] ?? [0.5, 0, 0.2];
    const others = this.pool.filter((o) => o !== f && o.here);
    let best = -Infinity;
    const side = this.half.x - this.col;
    const roam = !fresh && Math.random() < 0.35;
    const alone = f.who === this.solo || !HOME[f.who];
    for (let i = 0; i < 40; i++) {
      const z = f.leads ? 0.9 : hz + (Math.random() - 0.62) * 3.2;
      // Further back you can see more of the room.
      const wide = (10 - z) / 10;
      let x: number, y: number, off = 0;
      if (this.tall) {
        // A phone has no sides, so the page leaves them some room on top.
        x = (Math.random() - 0.5) * 1.6 * this.half.x * wide;
        y = (0.36 + Math.random() * 0.46) * this.half.y * wide;
      } else {
        const s = Math.random() < 0.5 ? -1 : 1;
        // Its own side, unless that one's full, or it feels like a trip.
        if (!alone && s !== Math.sign(hx) && !(roam && i % 2)) off = 1.4;
        off += 0.45 * Math.max(0, others.filter((o) => Math.sign(o.to.x) === s).length - others.length / 2);
        // All of it on the screen, and none of it on the words.
        const near = Math.min(0.5, (0.55 * f.rig.reach) / side), far = Math.max(near + 0.1, 1 - (0.5 * f.rig.reach) / side);
        const u = near + (far - near) * Math.random();
        x = s * (this.col + side * u) * wide;
        y = Math.min(0.8, Math.max(-0.62, hy + (Math.random() - 0.5) * 1.2)) * this.half.y * wide * (1 - 0.22 * f.rig.reach * 0.5);
      }
      let score = -off - Math.abs(z - hz) * 0.1 + Math.random() * 0.2;
      for (const o of others) {
        const d = Math.hypot(o.to.x / (10 - o.to.z) - x / (10 - z), o.to.y / (10 - o.to.z) - y / (10 - z)) * 10;
        score -= Math.max(0, (f.rig.reach + o.rig.reach) - d) * (f.leads || o.leads ? 3 : 2);
      }
      if (score > best) {
        best = score;
        f.to.set(x, y, z);
      }
    }
    f.moves = this.clock + 1.8 + Math.random() * 3.6;
  }

  private dustUp(f: Flyer, n: number): void {
    const d = this.dust;
    for (let k = 0; k < n; k++) {
      const i = DUST + (this.puff++ % PUFFS);
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.5) * 2, r = f.rig.reach * 0.5;
      const c = Math.sqrt(1 - e * e);
      const x = Math.cos(a) * c, y = e, z = Math.sin(a) * c;
      d.at.set([f.at.x + x * r * 0.7, f.at.y + y * r, f.at.z + z * r * 0.5], i * 3);
      const s = 1 + Math.random() * 2.2;
      d.v.set([x * s, y * s, z * s], i * 3);
      d.glow[i] = 1.6;
      d.size[i] = 0.03 + Math.random() * 0.06;
      d.tint.set([1, 0.93, 0.74], i * 3);
    }
  }

  /* drawing */

  private run(): void {
    if (this.frame || !this.shown) return;
    this.then = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (t: number): void => {
    this.frame = 0;
    if (!this.shown) return;
    const passed = Math.max(0.001, (t - this.then) / 1000);
    this.then = t;
    this.draw(Math.min(0.05, passed), passed);
    this.frame = requestAnimationFrame(this.tick);
  };

  /** One step of everything. Public so a film can be made of it. */
  draw(dt: number, passed = dt): void {
    const heard = this.now();
    this.clock += passed;
    while (this.waiting.length > 0 && this.waiting[0]!.at <= heard) {
      const g = this.waiting.shift()!;
      this.play(g, heard - g.at);
    }
    const calm = this.calm();
    const t = this.clock;

    let count = 0;
    if (t > this.door) {
      const over = (f: Flyer): number => t - (f.line >= 0 ? f.until + 0.12 : Math.max(f.until + 1, f.last + (STAYS[f.who] ?? 1.5)));
      const next = this.pool.filter((f) => f.here && over(f) > 0).sort((a, b) => over(b) - over(a))[0];
      if (next) {
        this.leave(next);
        this.door = t + 0.11;
      }
    }
    for (const f of this.pool) {
      if (!f.out.visible) continue;
      count += f.here ? 1 : 0;
      f.lead += ((f.leads && f.here ? 1 : 0) - f.lead) * (1 - Math.exp(-dt * 3));
      if (f.here && t > f.moves && !calm) this.seat(f);
      this.fly(f, dt, t, calm);
    }

    this.flash *= Math.exp(-dt * 4.5);
    this.lit += ((this.wake ? 1 : count > 0 ? 0.8 : 0.06) * (0.75 + 0.35 * this.flash) - this.lit) * (1 - Math.exp(-dt * 9));
    this.lampTo.set((this.ndc.x * this.half.x * (this.eye - 0.9)) / 10, (this.ndc.y * this.half.y * (this.eye - 0.9)) / 10, 0.9);
    this.lamp.lerp(this.lampTo, 1 - Math.exp(-dt * 7));
    this.word.position.copy(this.lamp);
    this.word.intensity = 40 * this.lit;

    // The more of them there are, the further back you stand.
    this.pull.to = Math.min(1, count / 14);
    const back = this.pull.step(dt);
    this.camera.position.set(calm ? 0 : Math.sin(t * 0.11) * 0.22, calm ? 0 : Math.sin(t * 0.083) * 0.14, (this.eye = 10 + 2.4 * back));
    this.camera.lookAt(0, 0, 0);

    const d = this.dust;
    for (let i = 0; i < DUST + PUFFS; i++) {
      if (i >= DUST) {
        if (d.glow[i]! < 0.01) continue;
        const drag = Math.exp(-dt * 4.2);
        for (let k = 0; k < 3; k++) d.v[i * 3 + k]! *= drag;
        d.glow[i]! *= Math.exp(-dt * 3.4);
      }
      for (let k = 0; k < 3; k++) d.at[i * 3 + k]! += d.v[i * 3 + k]! * dt;
      if (i < DUST && d.at[i * 3 + 1]! > 4.6) d.at[i * 3 + 1] = -4.6;
    }
    for (const name of ["position", "glow", "size", "tint"]) d.g.attributes[name]!.needsUpdate = true;
    d.m.uniforms.lit!.value = this.lit;

    let many = 0;
    for (const f of this.pool) if (f.out.visible && many < SHADOWS) this.shadows[many++]!.set(f.at.x, f.at.y, f.at.z, Math.max(0.01, f.rig.reach * 0.62 * f.size.x));
    // It's up when nothing's on, and comes down when somebody starts talking.
    this.house += ((this.wake || count > 0 ? 0.12 : 1) - this.house) * (1 - Math.exp(-dt * 1.1));
    const u = this.back.uniforms;
    u.many!.value = many;
    u.t!.value = t;
    u.lit!.value = this.lit;
    u.up!.value = this.house;
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
  }

  private readonly e = new Euler();
  private readonly pullV = new Vector3();
  private fly(f: Flyer, dt: number, t: number, calm: boolean): void {
    f.step(dt, t);
    const s = f.seed;
    const p = this.pullV.copy(f.to);
    const k = (this.eye - p.z) / (10 - p.z);
    p.x *= k;
    p.y *= k;
    if (!calm) p.add(V(Math.sin(t * 0.9 + s) * 0.42, Math.sin(t * 1.15 + s * 2) * 0.4 + Math.sin(t * 2.1 + s) * 0.07, Math.sin(t * 0.7 + s * 3) * 0.9));
    // Crossing to the other side is done round the back.
    const inside = 1 - Math.min(1, Math.abs(f.at.x) / (this.col * 1.15 * (this.eye / 10)));
    if (!this.tall && inside > 0) p.z -= 5.5 * inside;
    f.v.addScaledVector(p.sub(f.at), dt * 4.2).multiplyScalar(Math.exp(-dt * 2.5));
    f.at.addScaledVector(f.v, dt);
    f.out.position.copy(f.at);
    f.out.scale.setScalar(Math.max(0.0001, f.size.x) * (1 + 0.16 * f.lead) * (this.tall ? 0.6 : 1));

    const [px, py, pz] = POSE[f.who] ?? [0, 0, 0];
    const flip = Math.sign(f.at.x || 1) !== Math.sign((HOME[f.who] ?? [f.at.x || 1])[0]!) ? -1 : 1;
    const sway = calm ? 0 : 1;
    // It leans into where it's going, and nods at what it plays.
    this.e.set(
      px - f.v.y * 0.16 * sway + Math.sin(t * 0.7 + s) * 0.07 * sway + f.nod.step(dt) * 0.35,
      py * flip + f.v.x * 0.16 * sway + Math.sin(t * 0.5 + s * 1.7) * 0.16 * sway + f.spin.step(dt) * (calm ? 0 : 1),
      pz - f.v.x * 0.24 * sway + Math.sin(t * 0.6 + s * 2.3) * 0.07 * sway + f.nod.x * 0.2,
    );
    f.turn.rotation.copy(this.e);

    f.lit += ((f.line >= 0 ? 0.55 : 0.3) - f.lit) * (1 - Math.exp(-dt * 2.4));
    const shine = 0.16 + f.lit * (0.62 + 0.5 * f.lead);
    for (const m of f.kit.skins) m.envMapIntensity = shine;
  }

  /** For looking at. */
  get here(): string[] {
    return this.pool.filter((f) => f.here).map((f) => f.who);
  }
}
