import type { Show } from "./show";

/** Put your hand in it. Moving stirs the light; pressing lets some go. */
export function stir(canvas: HTMLElement, show: Show): void {
  let last: { x: number; y: number; t: number } | null = null;
  let hue = Math.random() * 360;
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    const [x, y, t] = [e.clientX - r.left, e.clientY - r.top, performance.now()];
    if (last && t - last.t < 120) {
      const dt = Math.max(8, t - last.t) / 1000;
      const [vx, vy] = [(x - last.x) / dt, (y - last.y) / dt];
      const speed = Math.hypot(vx, vy);
      hue += speed * 0.002;
      const k = Math.min(1, speed / 1600) * (e.buttons ? 0.5 : 0.09);
      const a = (hue * Math.PI) / 180;
      const c = [0.5 + 0.5 * Math.cos(a), 0.42 + 0.3 * Math.cos(a + 2.1), 0.75 + 0.25 * Math.cos(a + 4.2)] as const;
      show.glass.light(x, y, [c[0] * k, c[1] * k, c[2] * k], 26, [vx * 0.28, vy * 0.28]);
    }
    last = { x, y, t };
  });
  canvas.addEventListener("pointerleave", () => (last = null));
}
