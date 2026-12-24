import { BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, type Texture, type WebGLRenderer } from "three";

/** What the metal reflects: a black room with a few long lamps in it. */
export function light(renderer: WebGLRenderer): Texture {
  const scene = new Scene();
  const box = new BoxGeometry();
  const lamp = (color: number, power: number, at: [number, number, number], size: [number, number, number]): void => {
    const m = new Mesh(box, new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) }));
    m.position.set(...at);
    m.scale.set(...size);
    scene.add(m);
  };
  scene.add(new Mesh(new BoxGeometry(30, 30, 30), new MeshBasicMaterial({ color: 0x07070a, side: BackSide })));
  lamp(0xffe3bd, 16, [0, 9, -4], [9, 0.2, 3]);
  lamp(0xffc98a, 9, [-9, 3, -3], [0.2, 6, 1.4]);
  lamp(0xbfd0ff, 5, [10, 2, 1], [0.2, 9, 1.2]);
  lamp(0xe6ffb0, 10, [0, 0, 11], [3.4, 5, 0.2]);
  lamp(0xfff0dd, 3, [0, -9, 3], [8, 0.2, 1]);
  const made = new PMREMGenerator(renderer).fromScene(scene, 0.02);
  return made.texture;
}
