import { AdditiveBlending, CatmullRomCurve3, Group, Mesh, MeshBasicMaterial, PlaneGeometry, type BufferGeometry, type Texture } from "three";
import { ball, block, merge, mesh, once, painted, pipe, rod, Spring, turned, V, wedge, type Hit, type Kit, type Rig } from "./kit";
import { plate, wall } from "./strings";

/** The six other voices' instruments. Same rules as the orchestra: what moves is what's playing. */

type Edge = [number, number][];
const PI = Math.PI;

/** Points down one side, from the neck to the button, turned into the whole way round. */
function round(key: string, right: Edge, left?: Edge): Edge {
  return once(`round ${key}`, () => {
    const run = (p: Edge): Edge => new CatmullRomCurve3(p.map(([x, y]) => V(x, y)), false, "centripetal").getSpacedPoints(64).map((q) => [q.x, q.y]);
    const r = run(right);
    const l = left ? run(left) : r.map(([x, y]): [number, number] => [-x, y]);
    return [...r, ...l.slice(1, -1).reverse()];
  });
}

/** Strings that blur when they're plucked. */
class Strings {
  private readonly on: { m: Mesh; ring: number; x: number }[] = [];
  constructor(to: Group, at: readonly number[], y0: number, y1: number, z0: number, z1: number, pinch = 0.6) {
    for (const x of at) {
      const m = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: 0xfff1cf, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }));
      const a = V(x, y0, z0), b = V(x * pinch, y1, z1);
      m.position.copy(a.clone().lerp(b, 0.5));
      m.rotation.set(Math.atan2(z1 - z0, y1 - y0), 0, Math.atan2(a.x - b.x, y1 - y0));
      m.scale.set(0.01, a.distanceTo(b), 1);
      to.add(m);
      this.on.push({ m, ring: 0, x: m.position.x });
    }
  }
  pluck(i: number, vel: number): void {
    this.on[Math.max(0, Math.min(this.on.length - 1, i))]!.ring = 0.4 + 0.6 * vel;
  }
  step(dt: number, t: number): void {
    this.on.forEach((s, i) => {
      s.ring *= Math.exp(-dt * 2.4);
      s.m.scale.x = 0.006 + 0.03 * s.ring;
      s.m.position.x = s.x + Math.sin(t * 75 + i) * 0.004 * s.ring;
      (s.m.material as MeshBasicMaterial).opacity = 0.75 * s.ring;
    });
  }
}

const nearest = (open: readonly number[], midi: number): number => open.reduce((best, o, i) => (midi >= o - 0.5 ? i : best), 0);
const fan = (n: number, gap: number): number[] => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * gap);
const lines = (at: readonly number[], y0: number, y1: number, z0: number, z1: number, pinch: number, r: number): BufferGeometry[] => at.map((x) => rod(V(x, y0, z0), V(x * pinch, y1, z1), r, r, 5));

function top(key: string, light: string, dark: string, hole: number): Texture {
  return painted(key, 512, 640, (c) => {
    const g = c.createRadialGradient(256, 340, 30, 256, 340, 380);
    g.addColorStop(0, light);
    g.addColorStop(0.72, light);
    g.addColorStop(1, dark);
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 640);
    for (let x = 0; x < 512; x += 4) {
      c.fillStyle = `rgba(90,45,10,${0.03 + 0.09 * (Math.abs(Math.sin(x * 12.9898) * 43758.5) % 1)})`;
      c.fillRect(x, 0, 1.4, 640);
    }
    if (!hole) return;
    // The plate's picture runs 0.7 across and 1.1 down, like the violin's.
    c.save();
    c.translate(256, (0.5 - 0.1 / 1.1) * 640);
    c.scale(512 / 0.7, 640 / 1.1);
    for (const [r, w, s] of [[hole * 1.5, 0.006, "#3a1a08"], [hole * 1.38, 0.012, "#7a3a14"], [hole * 1.26, 0.006, "#3a1a08"]] as const) {
      c.beginPath();
      c.arc(0, 0, r, 0, 7);
      c.lineWidth = w;
      c.strokeStyle = s;
      c.stroke();
    }
    c.beginPath();
    c.arc(0, 0, hole, 0, 7);
    c.fillStyle = "#040201";
    c.fill();
    c.restore();
  });
}

export function guitar(kit: Kit): Rig {
  const inner = new Group();
  const edge = round("guitar", [[0, 0.5], [0.1, 0.496], [0.2, 0.44], [0.236, 0.34], [0.21, 0.22], [0.178, 0.13], [0.19, 0.03], [0.27, -0.1], [0.322, -0.25], [0.29, -0.4], [0.18, -0.482], [0, -0.5]]);
  const h = 0.085, open = [40, 45, 50, 55, 59, 64];
  const at = fan(6, 0.021);
  const shape = once("guitar", () => ({
    front: merge(plate(edge, h, 0.004)),
    back: merge(plate(edge, -h, -0.012), wall(edge, -h, h, 0)),
    trim: merge(wall(edge, h - 0.008, h + 0.006, -0.003), wall(edge, -h - 0.004, -h + 0.008, -0.003)),
    neck: merge(wedge(0.42, 1.28, [0.105, 0.08], [0.09, 0.05], h - 0.03, h - 0.01), wedge(1.27, 1.52, [0.11, 0.036], [0.145, 0.03], h - 0.012, h - 0.05)),
    black: merge(wedge(0.24, 1.28, [0.112, 0.014], [0.096, 0.014], h + 0.012, h + 0.012), block(V(0, -0.2, h + 0.014), 0.24, 0.045, 0.022)),
    metal: merge(
      ...lines(at, -0.19, 1.28, h + 0.034, h + 0.028, 0.8, 0.0024),
      ...Array.from({ length: 14 }, (_, i) => block(V(0, 1.28 - 1.0 * (1 - Math.pow(2, -(i + 1) / 12)) * 1.45, h + 0.02), 0.1, 0.005, 0.005)),
      ...[1.33, 1.4, 1.47].flatMap((y) => [-1, 1].flatMap((s) => [rod(V(s * 0.06, y, h - 0.03), V(s * 0.12, y, h - 0.03), 0.006, 0.006, 6), ball(V(s * 0.13, y, h - 0.03), 0.017, 0.7, 1.1, 0.6)])),
    ),
    bone: merge(block(V(0, -0.19, h + 0.029), 0.15, 0.007, 0.012), block(V(0, 1.278, h + 0.024), 0.096, 0.012, 0.014)),
  }));
  inner.add(
    mesh(shape.front, kit.varnish(top("guitar top", "#e0a75c", "#b06a28", 0.078))), mesh(shape.back, kit.wood(0x5d2812, 0.4)), mesh(shape.trim, kit.wood(0x1c0d06, 0.4)),
    mesh(shape.neck, kit.wood(0x6b3218, 0.45)), mesh(shape.black, kit.ebony()), mesh(shape.metal, kit.silver()), mesh(shape.bone, kit.matte(0xece2cc)),
  );
  const strings = new Strings(inner, at, -0.19, 1.28, h + 0.036, h + 0.031, 0.8);
  inner.position.y = -0.42;
  const body = new Group();
  body.add(inner);
  body.scale.setScalar(1.15);
  return { body, reach: 1.15, hit: (n) => strings.pluck(nearest(open, n.midi), n.vel), step: (dt, t) => strings.step(dt, t) };
}

export function bassGuitar(kit: Kit): Rig {
  const inner = new Group();
  const edge = round(
    "bass guitar",
    [[0.05, 0.3], [0.1, 0.32], [0.17, 0.42], [0.225, 0.38], [0.215, 0.24], [0.175, 0.1], [0.19, -0.05], [0.25, -0.2], [0.26, -0.36], [0.16, -0.48], [0, -0.5]],
    [[0.05, 0.3], [-0.06, 0.33], [-0.13, 0.5], [-0.19, 0.6], [-0.25, 0.54], [-0.24, 0.36], [-0.18, 0.14], [-0.2, -0.04], [-0.27, -0.2], [-0.28, -0.36], [-0.17, -0.48], [0, -0.5]],
  );
  const h = 0.045, open = [28, 33, 38, 43], at = fan(4, 0.028);
  const shape = once("bass guitar", () => ({
    paint: merge(plate(edge, h, 0.012), plate(edge, -h, -0.014), wall(edge, -h, h, 0)),
    neck: merge(wedge(0.2, 1.42, [0.1, 0.05], [0.074, 0.045], h, h), wedge(1.41, 1.72, [0.08, 0.03], [0.13, 0.028], h - 0.006, h - 0.03)),
    board: merge(wedge(0.12, 1.42, [0.106, 0.014], [0.078, 0.014], h + 0.03, h + 0.03)),
    black: merge(block(V(-0.03, -0.02, h + 0.022), 0.075, 0.05, 0.03), block(V(0.03, -0.07, h + 0.022), 0.075, 0.05, 0.03), ball(V(0.16, -0.24, h + 0.02), 0.022, 1, 1, 0.8), ball(V(0.13, -0.32, h + 0.02), 0.022, 1, 1, 0.8)),
    metal: merge(
      ...lines(at, -0.32, 1.42, h + 0.048, h + 0.044, 0.72, 0.0042), block(V(0, -0.34, h + 0.026), 0.14, 0.075, 0.03),
      ...Array.from({ length: 18 }, (_, i) => block(V(0, 1.42 - 1.74 * (1 - Math.pow(2, -(i + 1) / 12)), h + 0.038), 0.084, 0.006, 0.005)),
      ...[1.47, 1.54, 1.61, 1.68].flatMap((y) => [rod(V(-0.04, y, h), V(-0.12, y, h - 0.02), 0.008, 0.008, 6), ball(V(-0.145, y, h - 0.02), 0.03, 0.9, 0.7, 0.3)]),
    ),
  }));
  inner.add(
    mesh(shape.paint, kit.skin({ color: 0x8f1d14, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, side: 2 })), mesh(shape.neck, kit.wood(0xb9803f, 0.4)),
    mesh(shape.board, kit.wood(0x3a1c0e, 0.5)), mesh(shape.black, kit.ebony()), mesh(shape.metal, kit.silver()),
  );
  const strings = new Strings(inner, at, -0.32, 1.42, h + 0.053, h + 0.049, 0.72);
  inner.position.y = -0.58;
  const body = new Group();
  body.add(inner);
  body.scale.setScalar(1.05);
  return { body, reach: 1.2, hit: (n) => strings.pluck(nearest(open, n.midi), n.vel), step: (dt, t) => strings.step(dt, t) };
}

/** Sliced flat across the front. */
function cut(g: BufferGeometry, z: number): BufferGeometry {
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) if (p.getZ(i) > z) p.setZ(i, z);
  g.computeVertexNormals();
  return g;
}

export function sitar(kit: Kit): Rig {
  const inner = new Group();
  const at = fan(7, 0.0135);
  const shape = once("sitar", () => ({
    gourd: cut(turned([[-0.62, 0], [-0.61, 0.08], [-0.55, 0.2], [-0.44, 0.285], [-0.3, 0.315], [-0.16, 0.29], [-0.04, 0.21], [0.06, 0.12], [0.16, 0.07]], V(0, 0, 0), V(0, 1), 40).scale(1, 1, 0.8), 0.165),
    small: merge(turned([[-0.12, 0], [-0.1, 0.07], [-0.02, 0.115], [0.06, 0.1], [0.12, 0.03], [0.14, 0]], V(0, 1.12, -0.13), V(0, 1), 28)),
    face: merge(plate(round("sitar", [[0, 0.02], [0.09, -0.02], [0.17, -0.11], [0.225, -0.22], [0.232, -0.33], [0.19, -0.44], [0.1, -0.52], [0, -0.54]]), 0.158, 0.03)),
    neck: merge(wedge(0, 1.42, [0.12, 0.07], [0.1, 0.06], 0.11, 0.07), wedge(1.4, 1.54, [0.1, 0.055], [0.05, 0.04], 0.07, 0.05)),
    bone: merge(block(V(0, -0.36, 0.2), 0.12, 0.05, 0.02), block(V(0, 1.38, 0.108), 0.1, 0.012, 0.03), ...[0.2, 0.5, 0.8, 1.1].map((y) => block(V(0, y, 0.146 - y * 0.028), 0.03, 0.03, 0.004)), ball(V(0, 1.55, 0.05), 0.02)),
    metal: merge(
      ...lines(at, -0.36, 1.38, 0.214, 0.126, 0.9, 0.0018),
      // Bent up, so there's room to pull a string sideways.
      ...Array.from({ length: 18 }, (_, i) => { const y = 0.12 + i * 0.066, z = 0.152 - y * 0.028; return pipe([V(-0.062, y, z - 0.02), V(-0.045, y, z + 0.014), V(0, y, z + 0.022), V(0.045, y, z + 0.014), V(0.062, y, z - 0.02)], 0.0045, 6); }),
    ),
    pegs: merge(
      ...[1.44, 1.36, 1.24, 1.12, 1.0].flatMap((y, i) => [rod(V(-0.04, y, 0.07), V(-0.13, y, 0.07), 0.009, 0.012, 8), ball(V(-0.15, y, 0.07), 0.028, 0.8, 1, 1), ...(i < 2 ? [rod(V(0, y + 0.03, 0.08), V(0, y + 0.03, 0.17), 0.008, 0.011, 8), ball(V(0, y + 0.03, 0.18), 0.026)] : [])]),
      ...Array.from({ length: 9 }, (_, i) => rod(V(-0.05, 0.14 + i * 0.09, 0.1), V(-0.1, 0.14 + i * 0.09, 0.1), 0.006, 0.01, 6)),
    ),
  }));
  inner.add(
    mesh(shape.gourd, kit.varnish(gourd())), mesh(shape.small, kit.varnish(gourd())), mesh(shape.face, kit.wood(0xa8622c, 0.4)), mesh(shape.neck, kit.wood(0x5a2410, 0.4)),
    mesh(shape.bone, kit.matte(0xeee4cf)), mesh(shape.metal, kit.brass(0xe6c27a)), mesh(shape.pegs, kit.wood(0x33130a, 0.4)),
  );
  const strings = new Strings(inner, at, -0.36, 1.38, 0.218, 0.13, 0.9);
  inner.position.y = -0.45;
  const body = new Group();
  body.add(inner);
  body.scale.setScalar(1.15);
  let k = 0;
  return { body, reach: 1.2, hit: (n) => strings.pluck(n.midi < 50 ? 6 - (k++ % 3) : k++ % 2, n.vel), step: (dt, t) => strings.step(dt, t) };
}
const gourd = (): Texture =>
  painted("gourd", 512, 256, (c) => {
    c.fillStyle = "#8a4218";
    c.fillRect(0, 0, 512, 256);
    // Ribs.
    for (let i = 0; i < 16; i++) {
      const g = c.createLinearGradient(i * 32, 0, i * 32 + 32, 0);
      g.addColorStop(0, "rgba(20,5,0,.6)");
      g.addColorStop(0.3, "rgba(255,170,80,.18)");
      g.addColorStop(1, "rgba(20,5,0,.45)");
      c.fillStyle = g;
      c.fillRect(i * 32, 0, 32, 256);
    }
  });

export function kalimba(kit: Kit): Rig {
  const body = new Group();
  const N = 17;
  const shape = once("kalimba", () => ({
    box: merge(wedge(-0.62, 0.56, [0.82, 0.17], [0.98, 0.2])),
    hole: merge(turned([[0, 0.115], [0.004, 0.115], [0.005, 0]], V(0, -0.3, 0.088), V(0, 0, 1), 32)),
    ring: merge(turned([[0, 0.115], [0.01, 0.118], [0.01, 0.142], [0, 0.146]], V(0, -0.3, 0.086), V(0, 0, 1), 32)),
    bars: merge(block(V(0, 0.34, 0.115), 0.92, 0.035, 0.045), block(V(0, 0.22, 0.112), 0.9, 0.035, 0.035)),
    rail: merge(rod(V(-0.47, 0.285, 0.15), V(0.47, 0.285, 0.15), 0.012, 0.012, 8), ...[-0.44, 0, 0.44].map((x) => ball(V(x, 0.285, 0.155), 0.022))),
  }));
  body.add(mesh(shape.box, kit.skin({ map: top("kalimba", "#b5702f", "#6e3512", 0), roughness: 0.62, clearcoat: 0.2, clearcoatRoughness: 0.4 })), mesh(shape.hole, kit.matte(0x050302)), mesh(shape.ring, kit.wood(0x40200f)), mesh(shape.bars, kit.wood(0x3a1c0e, 0.4)), mesh(shape.rail, kit.silver()));
  const steel = kit.skin({ color: 0xb9c0c9, metalness: 0.85, roughness: 0.42 });
  // The longest is in the middle, and they go out from it left and right in turn.
  const tines = Array.from({ length: N }, (_, i) => {
    const slot = i === 0 ? 0 : (i % 2 ? 1 : -1) * Math.ceil(i / 2);
    const long = 0.92 - i * 0.026;
    const hinge = new Group();
    hinge.add(new Mesh(once(`tine ${i}`, () => merge(block(V(0, 0.42 - long / 2, 0), 0.036, long, 0.009), block(V(0, 0.44 - long, 0.004), 0.044, 0.06, 0.012))), steel));
    hinge.position.set(slot * 0.052, 0, 0.15);
    body.add(hinge);
    return { hinge, s: new Spring(0, 0, 2600, 7) };
  });
  body.rotation.x = 0;
  return {
    body, reach: 0.85,
    hit(n: Hit) {
      const s = tines[Math.max(0, Math.min(N - 1, Math.round(((n.midi - 55) / 34) * (N - 1))))]!.s;
      s.v += 7 + 9 * n.vel;
    },
    step(dt) {
      for (const { hinge, s } of tines) {
        if (Math.abs(s.x) + Math.abs(s.v) < 0.001) continue;
        for (let i = 0; i < 4; i++) s.step(dt / 4);
        hinge.rotation.x = s.x * 0.35;
      }
    },
  };
}

/** A grand, small, with its lid up. */
export function piano(kit: Kit): Rig {
  const inner = new Group();
  const LOW = 28, HIGH = 88;
  const WHITE = new Set([0, 2, 4, 5, 7, 9, 11]);
  const shape = once("piano", () => {
    // From above: keys along the front, the long side on the left, the curve on the right.
    const edge: Edge = round("piano", [[-0.78, 0.86], [-0.5, 0.95], [-0.2, 0.88], [0, 0.62], [0.2, 0.3], [0.5, 0.12], [0.72, -0.05], [0.78, -0.3], [0.78, -0.52]], [[-0.78, 0.86], [-0.78, 0.4], [-0.78, 0], [-0.78, -0.3], [-0.78, -0.52], [-0.4, -0.52], [0, -0.52], [0.4, -0.52], [0.78, -0.52]]);
    const flat = (g: BufferGeometry): BufferGeometry => g.rotateX(-PI / 2);
    return {
      case: merge(flat(merge(plate(edge, -0.12, 0), wall(edge, -0.12, 0.13, 0))), block(V(0, -0.09, 0.66), 1.56, 0.06, 0.3), block(V(-0.75, -0.02, 0.66), 0.06, 0.16, 0.3), block(V(0.75, -0.02, 0.66), 0.06, 0.16, 0.3), block(V(0, 0.09, 0.5), 1.46, 0.12, 0.02)),
      legs: merge(...[[-0.62, 0.55], [0.62, 0.55], [-0.45, -0.62]].flatMap(([x, z]) => [turned([[-0.82, 0.03], [-0.76, 0.04], [-0.7, 0.03], [-0.2, 0.06], [-0.12, 0.075]], V(x!, 0, z!), V(0, 1), 12)])),
      lid: merge(flat(merge(plate(edge, 0, 0.001), plate(edge, -0.02, -0.001), wall(edge, -0.02, 0, 0)))),
      gold: merge(flat(merge(plate(edge, 0, 0.001).scale(0.95, 0.94, 1)))),
      wires: merge(...Array.from({ length: 26 }, (_, i) => { const x = -0.7 + i * 0.055; return rod(V(x, 0.05, 0.4), V(x - 0.06, 0.05, Math.min(0.2, -0.78 + Math.max(0, x + 0.35) * 0.95)), 0.0035, 0.0035, 4); })),
      stick: merge(rod(V(0.7, 0.12, 0.1), V(0.42, 0.78, 0.1), 0.011, 0.011, 8)),
    };
  });
  const black = kit.skin({ color: 0x0c0c0e, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.05, side: 2 });
  const lid = new Group();
  lid.add(mesh(shape.lid, black));
  lid.position.set(-0.78, 0.13, 0);
  lid.children[0]!.position.x = 0.78;
  lid.rotation.z = 0.62;
  const gold = mesh(shape.gold, kit.brass(0xc99a4a));
  gold.position.y = 0.0;
  inner.add(mesh(shape.case, black), mesh(shape.legs, black), lid, gold, mesh(shape.wires, kit.silver()), mesh(shape.stick, black));
  const ivory = kit.skin({ color: 0xf1ebdd, roughness: 0.35, clearcoat: 0.6 });
  const dark = kit.ebony();
  const whites = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter((m) => WHITE.has(m % 12)).length;
  let w = 0;
  const keys = new Map<number, { m: Mesh; s: Spring; y: number }>();
  for (let midi = LOW; midi <= HIGH; midi++) {
    const isWhite = WHITE.has(midi % 12);
    const m = isWhite ? new Mesh(once("white key", () => block(V(0, 0, 0.12), 1.42 / whites - 0.004, 0.04, 0.25)), ivory) : new Mesh(once("black key", () => block(V(0, 0.02, 0.075), 0.022, 0.05, 0.15)), dark);
    const y = isWhite ? -0.03 : -0.005;
    m.position.set(-0.71 + (isWhite ? w + 0.5 : w) * (1.42 / whites), y, 0.54);
    if (isWhite) w++;
    inner.add(m);
    keys.set(midi, { m, s: new Spring(0, 0, 900, 40), y });
  }
  const down = new Map<number, number>();
  inner.position.set(0, 0.05, 0);
  const body = new Group();
  body.add(inner);
  body.scale.setScalar(0.95);
  return {
    body, reach: 1.15,
    hit(n) {
      const midi = Math.max(LOW, Math.min(HIGH, Math.round(n.midi)));
      keys.get(midi)!.s.to = 1;
      down.set(midi, Math.min(0.5, Math.max(0.16, n.hold)));
    },
    step(dt) {
      for (const [midi, left] of down) {
        if (left - dt <= 0) {
          keys.get(midi)!.s.to = 0;
          down.delete(midi);
        } else down.set(midi, left - dt);
      }
      for (const k of keys.values()) if (k.s.to || Math.abs(k.s.x) > 0.001) k.m.rotation.x = k.s.step(dt) * 0.16;
    },
  };
}
