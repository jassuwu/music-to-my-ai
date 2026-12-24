"""Listening with the eyes: what a render looks like next to real felt.

    .venv/bin/python src/directions/felt/lab/look.py .out/x.wav [more.wav] [--png]

Prints energy per octave, attack shape, silence and stereo, with the same
numbers from real felt pianos beside them. --png draws a spectrogram.
"""
import subprocess, sys, os
import numpy as np

SR = 24000
# Podington Bear, "Piano II - Felt" (a piano with a felt curtain between hammers
# and strings): Una Cosa, Telltale, Suppose It Is. And five phrases from
# Hewn.Marrow's "Felted Piano in Small Parts" on Freesound. Lowest and highest
# share of the energy in each octave, dB. Measured only, nothing taken.
REAL = {"31": (-27, -13), "63": (-17, -4), "125": (-12, -1), "250": (-11, -2), "500": (-19, -2), "1k": (-32, -20), "2k": (-49, -38), "4k": (-58, -48)}


def load(path, seconds=40):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-t", str(seconds), "-i", path, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)


def db(x):
    return 10 * np.log10(np.maximum(x, 1e-20))


def frames(x, n, hop):
    k = max(0, (len(x) - n) // hop + 1)
    return np.lib.stride_tricks.sliding_window_view(x, n)[::hop][:k]


def look(path, png):
    x = load(path)
    m = x.mean(1)
    P = np.abs(np.fft.rfft(frames(m, 4096, 1024) * np.hanning(4096), axis=1)) ** 2
    f = np.fft.rfftfreq(4096, 1 / SR)
    tot = P.sum()
    print(f"{os.path.basename(path)}  {len(m)/SR:.1f}s")
    row, flag = [], []
    for name, lo in zip(REAL, [31, 63, 125, 250, 500, 1000, 2000, 4000]):
        v = db(P[:, (f >= lo) & (f < lo * 2)].sum() / tot)
        a, b = REAL[name]
        row.append(f"{name}:{v:6.1f}{'' if a <= v <= b else ('^' if v > b else 'v')}")
    print("  octaves  " + "  ".join(row) + "   (^ over, v under real felt)")
    cen = (P * f).sum() / tot
    side = ((x[:, 0] - x[:, 1]) ** 2).mean() / 2 / (x**2).mean() / 1
    ild = db((x[:, 0] ** 2).mean()) - db((x[:, 1] ** 2).mean())
    e = db((frames(m, 480, 480) ** 2).mean(1))
    top = np.percentile(e, 95)
    print(f"  centroid {cen:.0f} Hz (real 180-490)  side {db(side/2):.1f} dB (real -6.5..-2)  L-R {ild:+.1f} dB  crest {20*np.log10(np.abs(x).max()) - db((x**2).mean()):.1f} dB  spread p10-p95 {top-np.percentile(e,10):.0f} dB (real 9-20)")
    if png:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        n = 4096
        S = np.abs(np.fft.rfft(frames(m, n, 512) * np.hanning(n), axis=1)) ** 2
        ff = np.fft.rfftfreq(n, 1 / SR)
        keys = np.arange(26, 112, 0.33)
        hz = 440 * 2 ** ((keys - 69) / 12)
        G = db(np.stack([np.interp(hz, ff, s) for s in S]).T)
        G -= G.max()
        fig, ax = plt.subplots(2, 1, figsize=(15, 8), gridspec_kw={"height_ratios": [5, 1]}, sharex=True)
        ax[0].imshow(G, origin="lower", aspect="auto", cmap="magma", vmin=-72, vmax=0, extent=[0, len(m) / SR, keys[0], keys[-1]])
        ax[0].set_yticks([28, 36, 48, 60, 72, 84, 96, 108], ["E1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"])
        ax[1].plot(np.arange(len(e)) * 0.02, e, lw=0.8)
        ax[1].set_ylim(top - 60, top + 8)
        ax[1].set_ylabel("dB")
        fig.tight_layout()
        fig.savefig(path[:-4] + ".png", dpi=80)
        print("  " + path[:-4] + ".png")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    for p in args:
        look(p, "--png" in sys.argv)
