/** bun lab/breath/speed.ts : processor seconds, not wall ones, for ten seconds of twenty reeds. */
import { Reeds } from "../../src/directions/breath/reeds";
const RATE = 48000;
const l = new Float32Array(128);
const r = new Float32Array(128);
const run = (reeds: number, seconds: number): number => {
  const it = new Reeds(RATE, 1);
  const push = (at: number): void => {
    for (let i = 0; i < reeds; i++) {
      it.play({ type: "note", stream: `s${i % 4}`, at, midi: 45 + i * 1.7, vel: 0.5, hold: Infinity, role: "inner", pan: 0, near: 1, cause: at, hint: { chair: Math.floor(i / 4), keep: 0.6 } });
    }
  };
  push(0);
  const warm = Math.ceil((2 * RATE) / 128);
  for (let b = 0; b < warm; b++) it.render(l, r, 128);
  const t = process.cpuUsage();
  for (let b = 0; b < (seconds * RATE) / 128; b++) {
    if (b % 375 === 0) push(2 + b * 128 / RATE);
    it.render(l, r, 128);
  }
  const u = process.cpuUsage(t);
  return seconds / ((u.user + u.system) / 1e6);
};
run(20, 2);
for (const n of [4, 8, 20]) console.log(`${n} reeds: ${run(n, 10).toFixed(0)}x real time, by processor time`);
