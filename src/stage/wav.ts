/** 24-bit stereo wav. */
export function wav(l: Float32Array, r: Float32Array, rate: number): Uint8Array {
  const n = l.length;
  const out = new Uint8Array(44 + n * 6);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string): void => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  text(0, "RIFF"); v.setUint32(4, 36 + n * 6, true); text(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 6, true);
  v.setUint16(32, 6, true); v.setUint16(34, 24, true);
  text(36, "data"); v.setUint32(40, n * 6, true);
  let p = 44;
  for (let i = 0; i < n; i++) {
    for (const x of [l[i]!, r[i]!]) {
      const q = Math.round(Math.max(-1, Math.min(1, x)) * 8388607);
      out[p++] = q & 255; out[p++] = (q >> 8) & 255; out[p++] = (q >> 16) & 255;
    }
  }
  return out;
}
