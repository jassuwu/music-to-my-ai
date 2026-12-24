import type { Rgb } from "../src/look/colour";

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
  for (int i=-7;i<=7;i++){ float k = exp(-float(i*i)/18.); s += k*texture(t, uv+d*float(i)).a; w += k; }
  o = vec4(0.,0.,0.,s/w);
}`;

const ADVECT = `${HEAD}
uniform sampler2D v, x; uniform float dt, fade, ratio;
void main(){ vec2 c = uv - dt*texture(v, uv).xy*vec2(1./ratio,1.); o = texture(x, c)*fade; }`;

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

const SHOW = `${HEAD}
uniform sampler2D ink, text, high; uniform vec2 px; uniform float now, size, ratio;
vec3 around(vec2 u, float l){ return textureLod(ink, clamp(u, .001, .999), l).rgb; }
float h(vec2 u){ return texture(high, u).a; }
float grain(vec2 q){ return fract(sin(dot(q, vec2(12.9898,78.233)))*43758.5453); }

// Light through moving water: bright where the ripples fold over themselves.
float fold(vec2 u){
  vec2 q = u*vec2(ratio,1.)*9.; float t = now*.35;
  for (int n=1;n<4;n++){ float f = float(n);
    q += vec2(.42/f*sin(f*1.7*q.y+t+f), .42/f*cos(f*1.5*q.x-t*.8+f*2.)); }
  float r = sin(q.x+q.y)*sin(q.x*1.3-q.y*.7);
  return pow(1.-abs(r), 7.);
}
// What you'd see looking down into it.
vec3 water(vec2 u){
  vec3 l = around(u, 0.);
  vec3 wide = around(u, 3.2);
  return l*(.62+1.5*fold(u)) + wide*(.22+.5*fold(u+.013));
}
// A room to reflect: a long window up and to the left, a thin lamp low on the right.
float room(vec3 n){
  vec2 q = n.xy;
  float window = smoothstep(.34,.42,q.y)*(1.-smoothstep(.66,.74,q.y))*smoothstep(-.62,-.5,q.x)*(1.-smoothstep(.12,.3,q.x));
  float bar = smoothstep(.05,.0,abs(q.x-.02));
  float lamp = smoothstep(.5,.58,q.x)*(1.-smoothstep(.7,.8,q.x))*smoothstep(-.6,-.3,q.y)*(1.-smoothstep(.1,.35,q.y));
  return window*(1.-.55*bar) + lamp*.45;
}
void main(){
  vec4 word = texture(text, uv);
  float a = word.a;
  vec2 e = px*1.25;
  vec2 g = vec2(h(uv+vec2(e.x,0.))-h(uv-vec2(e.x,0.)), h(uv+vec2(0.,e.y))-h(uv-vec2(0.,e.y)));
  float up = h(uv);
  vec3 n = normalize(vec3(-g*size*.15, 1.));

  vec3 c = water(uv)*.62 + around(uv, 5.)*.5;
  c += mix(vec3(.0022,.0018,.0058), vec3(.0050,.0036,.0125), uv.y);
  // The words keep light off the water, and throw what they caught at their feet.
  float shade = h(uv + vec2(-.5,1.5)*px*size*.1);
  c *= 1. - .78*shade*(1.-a);
  float lens = max(0., h(uv+vec2(0.,1.)*px*size*.2)-up*1.2);
  c += (around(uv+vec2(0.,1.)*px*size*.26, 1.)*1.5 + texture(text, uv+vec2(0.,1.)*px*size*.15).rgb*.05)*lens*(1.-a);

  if (a > .002) {
    vec3 tint = word.rgb/max(a,.001);
    float edge = 1.-n.z;
    // Looking through it: everything underneath, bent, blue more than red.
    vec2 bend = n.xy*px*size*1.15;
    vec3 through = vec3(water(uv-bend*.8).r, water(uv-bend).g, water(uv-bend*1.24).b);
    // Coloured glass passes its own colour best, and none of it is quite clear.
    vec3 body = through*(.55+1.5*tint) + around(uv, 3.)*(.35+tint);
    // Light gets in at the edges and runs round the inside.
    float ring = smoothstep(.12,.42,edge);
    float core = smoothstep(.55,.98,up);
    body += tint*(.075 + .10*core + .62*ring);
    body += around(uv+n.xy*.05, 3.8)*ring*3.4;
    // A bright line on the far side, where it comes back out.
    float out_ = smoothstep(.1,.55,dot(normalize(n.xy+1e-5), normalize(vec2(.35,-1.))))*smoothstep(.06,.3,edge);
    body += (tint*.55+around(uv-n.xy*.03, 2.)*1.4)*out_;
    float shine = room(n);
    body = body*(1.-.35*shine) + vec3(.92,.95,1.)*shine*.62;
    c = mix(c, body, a);
  }
  c = 1.-exp(-c*1.5);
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
  private readonly passes: Record<"blur" | "advect" | "splat" | "diverge" | "press" | "calm" | "show", Pass>;
  private ink!: Pair;
  private flow!: Pair;
  private force!: Pair;
  private div!: Tex;
  private high!: Pair;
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
    this.passes = { blur: pass(BLUR), advect: pass(ADVECT), splat: pass(SPLAT), diverge: pass(DIVERGE), press: pass(PRESS), calm: pass(CALM), show: pass(SHOW) };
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
    const levels = kind === "ink" ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, inside, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, kind === "ink" ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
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
    this.dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.2e6 / (this.wide * this.tall)));
    const w = Math.round(this.wide * this.dpr);
    const h = Math.round(this.tall * this.dpr);
    if (w === canvas.width && h === canvas.height && this.ink) return false;
    canvas.width = this.paper.width = w;
    canvas.height = this.paper.height = h;
    for (const t of [this.ink, this.flow, this.force, this.high, this.div].flat()) {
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
    this.flow = two(fw, fh, "flow");
    this.force = two(fw, fh, "one");
    this.div = this.tex(fw, fh, "one");
    this.high = two(Math.round(w / 2), Math.round(h / 2), "high");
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
    const r = reach / this.tall;
    this.run("splat", this.ink[1], { x: this.ink[0].t, at, what: [...colour], r, ratio });
    this.ink.reverse();
    if (!this.still && (push[0] || push[1])) {
      this.run("splat", this.flow[1], { x: this.flow[0].t, at, what: [push[0] / this.tall, -push[1] / this.tall, 0], r: r * 1.6, ratio });
      this.flow.reverse();
    }
  }

  /** `fade`: how much light is left after a second. */
  frame(now: number, fade: number): void {
    const { gl, ink, flow, force, div, high } = this;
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
      const step = this.size * 0.021;
      this.run("blur", high[0], { t: this.textTex, d: [step / this.wide, 0] });
      this.run("blur", high[1], { t: high[0].t, d: [0, step / this.tall] });
    }
    if (!this.still) {
      const px = [1 / flow[0].w, 1 / flow[0].h];
      this.run("advect", flow[1], { v: flow[0].t, x: flow[0].t, dt, fade: Math.pow(0.28, dt), ratio });
      flow.reverse();
      this.run("diverge", div, { v: flow[0].t, px });
      for (let i = 0; i < 14; i++) {
        this.run("press", force[1], { q: force[0].t, d: div.t, px });
        force.reverse();
      }
      this.run("calm", flow[1], { q: force[0].t, v: flow[0].t, px });
      flow.reverse();
    }
    this.run("advect", ink[1], { v: flow[0].t, x: ink[0].t, dt: this.still ? 0 : dt, fade: Math.pow(fade, dt), ratio });
    ink.reverse();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, ink[0].t);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.run("show", null, { ink: ink[0].t, text: this.textTex, high: high[1].t, px: [1 / this.wide, 1 / this.tall], now: this.still ? 3 : now % 1000, size: this.size, ratio });
  }
}
