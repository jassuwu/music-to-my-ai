/**
 * What a piano note is tuned to, as an ear hears it: the first few partials,
 * each a little sharp of the last because the strings are stiff, weighed by how
 * strong they are. scripts/pack.ts looks only at the fundamental, which low
 * down is the weakest thing in the sound.
 */
export function pitch(channels: readonly Float32Array[], midi: number, rate: number): number {
  const from = Math.floor(0.08 * rate);
  const n = Math.min(channels[0]!.length - from, Math.floor(0.9 * rate));
  if (n < rate * 0.1) return midi;
  const windowed = channels.map((x) =>
    Float64Array.from({ length: n }, (_, i) => x[from + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))),
  );
  const mag = (hz: number): number => {
    let total = 0;
    for (const x of windowed) {
      const w = (2 * Math.PI * hz) / rate;
      const c = 2 * Math.cos(w);
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < n; i++) {
        const v = x[i]! + c * s1 - s2;
        s2 = s1;
        s1 = v;
      }
      total += s1 * s1 + s2 * s2 - c * s1 * s2;
    }
    return total;
  };
  const f0 = 440 * Math.pow(2, (midi - 69) / 12);
  let sum = 0;
  let weight = 0;
  for (const k of midi < 45 ? [1, 2, 3, 4] : midi < 60 ? [1, 2, 3] : midi < 80 ? [1, 2] : [1]) {
    let best = 0;
    let top = -1;
    for (let c = -45; c <= 60; c += 5) {
      const g = mag(f0 * k * Math.pow(2, c / 1200));
      if (g > top) [top, best] = [g, c];
    }
    for (let c = best - 4; c <= best + 4; c++) {
      const g = mag(f0 * k * Math.pow(2, c / 1200));
      if (g > top) [top, best] = [g, c];
    }
    // Stiffness sharpens partial k by about this much; take it back off.
    const stiff = 866 * 1.2e-4 * Math.pow(2, Math.abs(midi - 50) / 12) * (k * k - 1);
    const w = Math.sqrt(top);
    sum += w * (best - Math.min(12, stiff));
    weight += w;
  }
  return midi + sum / weight / 100;
}
