/**
 * The topmost skin: the difference between rendered footage and a film that
 * was, somewhere, actually watched is imperfection — corners that fall off,
 * grain that photons actually have, and a breath of light and a flinch of
 * shake on the one moment this thing asks anyone to feel something. All of it
 * sits under the noise floor except right there, because a viewer should feel
 * this layer, not see it.
 */
import { COLOR, type Layout } from "../theme";

/** Big enough that the repeat never reads as a tile. */
const GRAIN_SIZE = 220;

/**
 * A static feTurbulence tile, built once. Only its `backgroundPosition`
 * moves — regenerating the SVG itself every frame is the expensive way to
 * get dirt on the lens instead of grain.
 */
const GRAIN_URL = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='${GRAIN_SIZE}' height='${GRAIN_SIZE}'>` +
    `<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2'/>` +
    `<feColorMatrix type='matrix' values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.9 0'/></filter>` +
    `<rect width='100%' height='100%' filter='url(#n)'/></svg>`,
)}`;

/** Cheap deterministic 0-1 hash: same input always paints the same grain, no Math.random. */
const hash = (n: number) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

const LETTERBOX = 44;

export const FilmLook: React.FC<{
  readonly layout: Layout;
  readonly t: number;
  /** 0-1, how hard the current moment is hitting. Drives the bloom and shake. */
  readonly impact: number;
}> = ({ layout, t, impact }) => {
  const frame = Math.round(t * 30);
  const grainX = Math.floor(hash(frame) * GRAIN_SIZE);
  const grainY = Math.floor(hash(frame + 1000) * GRAIN_SIZE);

  // A flinch, not a wobble: decays with impact and never exceeds a few pixels.
  const shakeX = Math.sin(t * 37.1) * 5 * impact;
  const shakeY = Math.cos(t * 29.3) * 5 * impact;

  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        pointerEvents: "none",
      }}
    >
      {/* 1. Vignette — shaping, not darkening. Static. */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: "radial-gradient(ellipse at 50% 46%, transparent 42%, rgba(0,0,0,0.55) 100%)",
        }}
      />

      {/* 2. Grain — animated per frame or it is a dirty lens, not film. */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundImage: `url("${GRAIN_URL}")`,
          backgroundSize: `${GRAIN_SIZE}px ${GRAIN_SIZE}px`,
          backgroundPosition: `${-grainX}px ${-grainY}px`,
          opacity: 0.06,
          mixBlendMode: "overlay",
        }}
      />

      {/* 3 + 4. Bloom and its shake — the only two things that ever move here. */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: `radial-gradient(circle at 50% 48%, ${COLOR.mark} 0%, transparent 65%)`,
          opacity: impact * 0.1,
          scale: 1 + impact * 0.012,
          translate: `${shakeX}px ${shakeY}px`,
        }}
      />

      {/* 5. Letterbox — above everything, wide format only. */}
      {layout.format === "wide" ? (
        <>
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: LETTERBOX,
              background: COLOR.background,
            }}
          />
          <div
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              height: LETTERBOX,
              background: COLOR.background,
            }}
          />
        </>
      ) : null}
    </div>
  );
};
