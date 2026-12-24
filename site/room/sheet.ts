/** Every instrument in a row, to look at while making them. Not on the site. */
import { AmbientLight, DirectionalLight, Group, PerspectiveCamera, PointLight, Scene, WebGLRenderer, ACESFilmicToneMapping } from "three";
import { Kit } from "./kit";
import { light } from "./light";
import { INSTRUMENTS } from "./instruments";

const only = new URLSearchParams(location.search).get("only")?.split(",");
const names = Object.keys(INSTRUMENTS).filter((n) => !only || only.includes(n));
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = ACESFilmicToneMapping;
document.body.append(renderer.domElement);
const scene = new Scene();
const env = light(renderer);
const cols = Math.min(names.length, names.length > 9 ? 6 : 3);
const rows = Math.ceil(names.length / cols);
const camera = new PerspectiveCamera(20, innerWidth / innerHeight, 0.1, 100);
camera.position.z = Math.max(rows * 1.45, (cols * 1.45 * innerHeight) / innerWidth) / Math.tan((10 * Math.PI) / 180);
const top = new DirectionalLight(0xffe2b8, 2.2);
top.position.set(2, 6, -3);
const word = new PointLight(0xe6ffb8, 40, 0, 1.6);
word.position.set(-2, 1, 5);
scene.add(top, word, new AmbientLight(0xffffff, 0.15));
const rigs = names.map((n, i) => {
  const rig = INSTRUMENTS[n]!(new Kit(env));
  const g = new Group();
  g.add(rig.body);
  g.scale.setScalar(1.25 / rig.reach);
  g.position.set(((i % cols) - (cols - 1) / 2) * 2.9, ((rows - 1) / 2 - Math.floor(i / cols)) * 2.9, 0);
  g.rotation.set(0.12, -0.42, 0);
  scene.add(g);
  return rig;
});
(window as any).pose = (t: number) => {
  for (const r of rigs) r.hit({ midi: 57, vel: 0.8, hold: 2, art: "sus" });
  for (let i = 0; i < t * 60; i++) for (const r of rigs) r.step(1 / 60, i / 60);
  renderer.render(scene, camera);
  return `${renderer.info.render.triangles} triangles, ${renderer.info.render.calls} calls`;
};
