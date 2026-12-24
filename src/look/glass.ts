import type { Rgb } from "./colour";

/**
 * Words made of glass, lying on dark water. A note lets go of some light under
 * the word that caused it. The light is ink in a small fluid: it drifts, it
 * mixes, you can stir it, and it dies away about when the note does. The words
 * bend whatever is under them.
 *
 * Text is drawn with a 2D canvas (so any font and any line works), blurred into
 * a height, and the height is what bends the light.
 */
const QUAD = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;
const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;`;

const BLUR = `${HEAD}
uniform sampler2D t; uniform vec2 d;
void main(){
  float s = 0., w = 0.;
  for (int i=-14;i<=14;i++){ float k = exp(-float(i*i)/72.); s += k*texture(t, uv+d*float(i)).a; w += k; }
  o = vec4(0.,0.,0.,s/w);
}`;

// The bright part of a light goes quickly. What it stains the water with goes slowly.
const ADVECT = `${HEAD}
uniform sampler2D v, x; uniform float dt, fade, stain, keep, ratio, slide;
void main(){
  vec2 from = uv - dt*texture(v, uv).xy*vec2(1./ratio,1.) - vec2(0.,slide);
  // What scrolls in was never lit. It takes after its neighbour and forgets, so there's no edge.
  float past = max(-from.y, from.y - 1.);
  vec4 q = texture(x, vec2(from.x, past > 0. ? clamp(from.y, past, 1. - past) : from.y))*exp(-6.*max(0., past));
  float l = max(max(abs(q.x),abs(q.y)),abs(q.z));
  o = q*mix(stain, fade, smoothstep(keep*.5, keep*2., l));
}`;
// Far wider than the light itself, and smooth.
const GLOW = `${HEAD}
uniform sampler2D x; uniform vec2 d;
void main(){
  vec3 s = vec3(0.); float w = 0.;
  for (int i=-9;i<=9;i++){ float k = exp(-float(i*i)/32.); s += k*min(texture(x, uv+d*float(i)).rgb, 6.); w += k; }
  o = vec4(s/w, 1.);
}`;

const SPLAT = `${HEAD}
uniform sampler2D x; uniform vec2 at; uniform vec3 what; uniform float r, ratio;
void main(){ vec2 q = (uv-at)*vec2(ratio,1.); o = texture(x, uv) + vec4(what*exp(-dot(q,q)/(r*r)), 0.); }`;

const DIVERGE = `${HEAD}
uniform sampler2D v; uniform vec2 px;
void main(){
  float a = texture(v, uv-vec2(px.x,0.)).x, b = texture(v, uv+vec2(px.x,0.)).x;
  float c = texture(v, uv-vec2(0.,px.y)).y, d = texture(v, uv+vec2(0.,px.y)).y;
  o = vec4(.5*(b-a+d-c),0.,0.,1.);
}`;
const PRESS = `${HEAD}
uniform sampler2D q, d; uniform vec2 px;
void main(){
  float s = texture(q, uv-vec2(px.x,0.)).x + texture(q, uv+vec2(px.x,0.)).x + texture(q, uv-vec2(0.,px.y)).x + texture(q, uv+vec2(0.,px.y)).x;
  o = vec4((s-texture(d, uv).x)*.25,0.,0.,1.);
}`;
const CALM = `${HEAD}
uniform sampler2D q, v; uniform vec2 px;
void main(){
  vec2 g = vec2(texture(q, uv+vec2(px.x,0.)).x-texture(q, uv-vec2(px.x,0.)).x, texture(q, uv+vec2(0.,px.y)).x-texture(q, uv-vec2(0.,px.y)).x);
  o = vec4(texture(v, uv).xy-.5*g,0.,1.);
}`;

// The words are set in something soft. Water that moves takes them with it, and they swing back.
const SWAY = `${HEAD}
uniform sampler2D x, v; uniform float dt;
void main(){
  vec4 s = texture(x, uv);
  vec2 go = s.zw + (11.*texture(v, uv).xy - 230.*s.xy - 9.*s.zw)*dt;
  vec2 at = s.xy + go*dt;
  float l = length(at);
  o = vec4(at*min(1., .035/max(l,1e-5)), go);
}`;

/**
 * Light on the bottom of a pool: bright where the ripples above it fold it over
 * itself. Cells that drift, and the seams between them, twice.
 */
const WEB = `${HEAD}
uniform float now, ratio, down, ripple;
vec2 two(vec2 q){ return fract(sin(vec2(dot(q,vec2(127.1,311.7)),dot(q,vec2(269.5,183.3))))*43758.5453); }
float seam(vec2 q, float t){
  vec2 i = floor(q), f = fract(q);
  float a = 9., b = 9.;
  for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++){
    vec2 g = vec2(float(x),float(y));
    vec2 o = two(i+g);
    vec2 d = g + .5+.42*sin(t+6.2831*o) - f;
    float l = length(d);
    b = min(b, max(l, a)); a = min(a, l);
  }
  return 1.-smoothstep(0., .5, b-a);
}
void main(){
  // The bottom is further away than the words, so it goes by slower.
  vec2 q = (uv*vec2(ratio,1.) - vec2(0.,down*.55))/ripple;
  float t = now*.55;
  // Bend it first, or it looks like tiles.
  q += .035*vec2(sin(q.y*9.+t*.7)+sin(q.y*17.-t), cos(q.x*8.-t*.6)+sin(q.x*15.+t*.9));
  // They wander in a big slow circle, not off into the distance, so it all comes round again. See LOOP.
  float big = seam(q*4.2+.6*vec2(sin(t*.1),cos(t*.1)), t);
  float small = seam(q*7.7+.7*vec2(cos(t*.1),sin(t*.1))+3.1, t*1.25+2.);
  float f = pow(big, 3.2)*.8 + pow(small, 4.)*.38 + pow(big*small, 2.)*1.1;
  o = vec4(f,0.,0.,1.);
}`;

/** Seconds after which every wave in WEB is where it began. Any other number and the water jumps. */
const LOOP = (40 * Math.PI) / 0.55;

const SHOW = `${HEAD}
uniform sampler2D ink, glow, web, text, high, sway; uniform vec2 px; uniform float now, size, ratio, lit, big;
vec3 near(vec2 u){ return texture(ink, u).rgb; }
vec3 wide(vec2 u){ return texture(glow, u).rgb; }
float h(vec2 u){ return texture(high, u).a; }
float grain(vec2 q){ return fract(sin(dot(q, vec2(12.9898,78.233)))*43758.5453); }

// What you'd see looking down into it.
vec3 water(vec2 u){
  float f = texture(web, u).r;
  vec3 l = near(u), w = wide(u);
  vec3 deep = mix(vec3(.0035,.003,.010), vec3(.010,.0065,.026), u.y);
  return deep*(1.+2.2*f) + l*(.55+1.3*f) + w*(.55+1.9*f);
}
void main(){
  // Where this bit of the word was before the water got to it.
  vec2 at = uv - texture(sway, uv).xy*vec2(1./ratio,1.);
  vec4 word = texture(text, at);
  float a = word.a;
  vec2 e = px*max(1., size*.02);
  vec2 g = vec2(h(at+vec2(e.x,0.))-h(at-vec2(e.x,0.)), h(at+vec2(0.,e.y))-h(at-vec2(0.,e.y)));
  float up = h(at);
  // Big letters are rounded all the way over, like a bead of water. Small ones are nearly flat, or they'd be all edge.
  vec3 n = normalize(vec3(-g*mix(1.1, 4.2, big), 1.));

  vec3 c = water(uv);
  // They keep light off the water, and gather what they caught at their feet.
  float shade = h(at + vec2(-.5,1.6)*px*size*.09);
  c *= 1.-mix(.5,.8,big)*smoothstep(0., mix(.4, 1., big), shade)*(1.-a);
  // On its way from one to the other a letter is as bright as what's behind it. A thin dark line round it carries it over.
  float glare = smoothstep(.3, 1.7, max(max(near(uv).r, near(uv).g), near(uv).b));
  c *= 1.-.55*glare*smoothstep(.03, .5, up)*(1.-a);
  float foot = max(0., h(at+vec2(-.2,1.)*px*size*.17)-up);
  c += (wide(uv)*1.1 + near(uv+vec2(0.,1.)*px*size*.2)*1.4)*(.25+texture(text, at+vec2(0.,1.)*px*size*.13).rgb)*foot*(1.-a)*mix(.5,1.,big);

  if (a > .002) {
    vec3 tint = word.rgb/max(a,.001);
    tint *= tint;
    float edge = 1.-n.z;
    // A lens: the far side turns up on the near side, blue bent more than red.
    vec2 bend = n.xy*px*size*1.3;
    vec3 through = vec3(water(uv+bend*.86).r, water(uv+bend).g, water(uv+bend*1.16).b);
    // Coloured glass lets its own colour through, and a lit room fills it a little.
    vec3 body = through*(.35+2.1*tint);
    vec3 fill = wide(uv)*1.6 + near(uv)*.5;
    body += tint*(mix(.42, .16, big) + fill*1.3)*(.55+.75*smoothstep(.45,1.,up));
    // Light from above goes in at the top and pools inside the far edge.
    float pool = smoothstep(.0,.75,dot(n.xy, vec2(-.38,-.92)))*smoothstep(.02,.2,edge);
    body += (tint*.55 + fill*tint*3. + fill*.4)*pool;
    // The very edge, where you look along the glass, not through it.
    float rim = smoothstep(.34,.62,edge);
    body = mix(body, tint*.06 + fill*.5, rim*.55);
    // One lamp, up and to the left: a hard small glint and a soft one round it.
    vec3 lamp = normalize(vec3(-.42,.72,.62));
    float s = max(0., dot(reflect(vec3(0.,0.,-1.), n), lamp));
    vec3 glint = vec3(1.,.97,.93)*(mix(.12, 1.6, big)*smoothstep(mix(.9,.965,big),.99,s) + mix(.05,.16,big)*pow(s, 9.));
    body += glint;
    // Too thin to be glass: plain letters, lit from below.
    body = mix(tint*(.72 + 1.6*fill), body, smoothstep(mix(.5,.26,big), mix(.95,.52,big), up));
    // Over a bright light a letter is the dark thing, not the light one: the same colour, deep.
    body = mix(body, tint*tint*.2 + glint*.6*big, .88*glare);
    c = mix(c, body, a);
  }
  c = 1.-exp(-c*1.6*lit);
  c = pow(c, vec3(1./2.2));
  c += (grain(gl_FragCoord.xy+fract(now))-.5)/160.;
  o = vec4(c,1.);
}`;

interface Pass {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}
interface Tex {
  t: WebGLTexture;
  f: WebGLFramebuffer;
  w: number;
  h: number;
}
type Kind = "ink" | "flow" | "one" | "high";
type Pair = [Tex, Tex];

export class Glass {
  private readonly gl: WebGL2RenderingContext;
  private readonly passes: Record<"web" | "glow" | "blur" | "advect" | "splat" | "diverge" | "press" | "calm" | "sway" | "show", Pass>;
  private ink!: Pair;
  private flow!: Pair;
  private sway!: Pair;
  private force!: Pair;
  private div!: Tex;
  private web!: Tex;
  private high!: Pair;
  private glow!: Pair;
  private readonly textTex: WebGLTexture;
  readonly paper = document.createElement("canvas");
  readonly pen: CanvasRenderingContext2D;
  private stale = true;
  private last = 0;
  /** CSS pixels. */
  wide = 0;
  tall = 0;
  dpr = 1;
  /** Size of the words, in CSS px: how thick the glass is. */
  size = 48;
  /** No drifting. Lights still come and go. */
  still = false;
  /** How far down the page we are, in CSS px, and how light it is there, 0-1. */
  down = 0;
  lit = 1;
  /** How big the ripples are, against the height of it. Something small wants bigger ones. */
  ripple = 1;
  /** How many of the pixels to bother with, 0-1. */
  sharp = 1;
  private slid = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) throw new Error("no webgl2");
    this.gl = gl;
    const pass = (fs: string): Pass => {
      const p = gl.createProgram()!;
      for (const [type, src] of [[gl.VERTEX_SHADER, QUAD], [gl.FRAGMENT_SHADER, fs]] as const) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
        gl.attachShader(p, s);
      }
      gl.bindAttribLocation(p, 0, "p");
      gl.linkProgram(p);
      const u: Pass["u"] = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const name = gl.getActiveUniform(p, i)!.name;
        u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    };
    this.passes = { web: pass(WEB), glow: pass(GLOW), blur: pass(BLUR), advect: pass(ADVECT), splat: pass(SPLAT), diverge: pass(DIVERGE), press: pass(PRESS), calm: pass(CALM), sway: pass(SWAY), show: pass(SHOW) };
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.textTex = gl.createTexture()!;
    this.pen = this.paper.getContext("2d")!;
    this.resize();
  }

  private tex(w: number, h: number, kind: Kind): Tex {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    const inside = kind === "high" ? gl.RGBA8 : kind === "flow" ? gl.RG16F : kind === "one" ? gl.R16F : gl.RGBA16F;
    gl.texStorage2D(gl.TEXTURE_2D, 1, inside, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, f, w, h };
  }

  /** True if the size changed, and so everything drawn on `pen` is gone. */
  resize(): boolean {
    const { gl, canvas } = this;
    this.wide = Math.max(1, canvas.clientWidth);
    this.tall = Math.max(1, canvas.clientHeight);
    // Sharp, but never more than about three million pixels.
    this.dpr = this.sharp * Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.2e6 / (this.wide * this.tall)));
    const w = Math.round(this.wide * this.dpr);
    const h = Math.round(this.tall * this.dpr);
    if (w === canvas.width && h === canvas.height && this.ink) return false;
    canvas.width = this.paper.width = w;
    canvas.height = this.paper.height = h;
    const before = this.ink?.[0];
    for (const t of [this.ink?.[1], this.sway, this.flow, this.force, this.high, this.glow, this.div, this.web].flat()) {
      if (!t) continue;
      gl.deleteTexture(t.t);
      gl.deleteFramebuffer(t.f);
    }
    const small = (long: number): [number, number] => {
      const k = long / Math.max(w, h);
      return [Math.max(16, Math.round(w * k)), Math.max(16, Math.round(h * k))];
    };
    const [iw, ih] = small(512);
    const [fw, fh] = small(160);
    const two = (a: number, b: number, k: Kind): Pair => [this.tex(a, b, k), this.tex(a, b, k)];
    this.ink = two(iw, ih, "ink");
    this.glow = two(...small(128), "ink");
    this.flow = two(fw, fh, "flow");
    this.sway = two(fw, fh, "ink");
    this.force = two(fw, fh, "one");
    this.div = this.tex(fw, fh, "one");
    this.web = this.tex(...small(720), "one");
    this.high = two(Math.round(w / 2), Math.round(h / 2), "high");
    if (before) {
      // Turning a phone round shouldn't put the lights out.
      this.run("advect", this.ink[0], { v: this.flow[0].t, x: before.t, dt: 0, fade: 1, stain: 1, keep: 1, slide: 0, ratio: 1 });
      gl.deleteTexture(before.t);
      gl.deleteFramebuffer(before.f);
    }
    this.stale = true;
    return true;
  }

  /** Call after drawing on `pen`. */
  written(): void {
    this.stale = true;
  }

  private run(name: keyof Glass["passes"], into: Tex | null, set: Record<string, number | number[] | WebGLTexture>): void {
    const { gl } = this;
    const { p, u } = this.passes[name];
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into?.f ?? null);
    gl.viewport(0, 0, into?.w ?? this.canvas.width, into?.h ?? this.canvas.height);
    let unit = 0;
    for (const [k, v] of Object.entries(set)) {
      const at = u[k] ?? null;
      if (typeof v === "number") gl.uniform1f(at, v);
      else if (Array.isArray(v)) {
        if (v.length === 2) gl.uniform2f(at, v[0]!, v[1]!);
        else gl.uniform3f(at, v[0]!, v[1]!, v[2]!);
      } else {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, v);
        gl.uniform1i(at, unit++);
      }
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Let light go at a place. Places, reach and push in CSS px. */
  light(x: number, y: number, colour: Rgb, reach: number, push: readonly [number, number] = [0, 0]): void {
    const at = [x / this.wide, 1 - y / this.tall];
    const ratio = this.wide / this.tall;
    // Someone who asked for less movement didn't ask for flashes instead.
    const r = (reach * (this.still ? 1.35 : 1)) / this.tall;
    const k = this.still ? 0.4 : 1;
    this.run("splat", this.ink[1], { x: this.ink[0].t, at, what: colour.map((c) => c * k), r, ratio });
    this.ink.reverse();
    if (!this.still && (push[0] || push[1])) {
      this.run("splat", this.flow[1], { x: this.flow[0].t, at, what: [push[0] / this.tall, -push[1] / this.tall, 0], r: r * 1.6, ratio });
      this.flow.reverse();
    }
  }

  /** The words moved up by this much, and take their light with them. */
  slide(by: number): void {
    this.slid += by;
  }

  /** `fade`: how much light is left after a second. */
  frame(now: number, fade: number): void {
    const { gl, ink, flow, sway, force, div, high, glow } = this;
    const dt = Math.min(0.033, Math.max(0.001, now - this.last));
    this.last = now;
    const ratio = this.wide / this.tall;
    if (this.stale) {
      this.stale = false;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.paper);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      // Small steps. Big ones show, as terraces round a thick letter.
      const step = Math.max(this.size * 0.021, 1.05) / 2;
      this.run("blur", high[0], { t: this.textTex, d: [step / this.wide, 0] });
      this.run("blur", high[1], { t: high[0].t, d: [0, step / this.tall] });
    }
    if (!this.still) {
      const px = [1 / flow[0].w, 1 / flow[0].h];
      this.run("advect", flow[1], { v: flow[0].t, x: flow[0].t, dt, fade: Math.pow(0.28, dt), stain: Math.pow(0.28, dt), keep: 1, slide: 0, ratio });
      flow.reverse();
      this.run("diverge", div, { v: flow[0].t, px });
      for (let i = 0; i < 14; i++) {
        this.run("press", force[1], { q: force[0].t, d: div.t, px });
        force.reverse();
      }
      this.run("calm", flow[1], { q: force[0].t, v: flow[0].t, px });
      flow.reverse();
      this.run("sway", sway[1], { x: sway[0].t, v: flow[0].t, dt });
      sway.reverse();
    }
    this.run("advect", ink[1], { v: flow[0].t, x: ink[0].t, dt: this.still ? 0 : dt, fade: Math.pow(fade, dt), stain: Math.pow(0.9, dt), keep: 0.09, slide: this.slid / this.tall, ratio });
    this.slid = 0;
    ink.reverse();
    this.run("glow", glow[0], { x: ink[0].t, d: [1 / glow[0].w, 0] });
    this.run("glow", glow[1], { x: glow[0].t, d: [0, 1 / glow[0].h] });
    const at = this.still ? 3 : now % LOOP;
    // Small letters haven't the pixels for a sharp glint.
    const k = Math.min(1, Math.max(0, (this.size * this.dpr - 34) / 50));
    this.run("web", this.web, { now: at, ratio, down: this.down / this.tall, ripple: this.ripple });
    this.run("show", null, { ink: ink[0].t, glow: glow[1].t, web: this.web.t, text: this.textTex, high: high[1].t, sway: sway[0].t, px: [1 / this.wide, 1 / this.tall], now: at, size: this.size, ratio, lit: this.lit, big: k * k * (3 - 2 * k) });
  }
}
