/**
 * The piano roll along the bottom edge: the score, being written.
 *
 * Every mark is one entry from `score.generated.ts`, which is one note the
 * mapping asked the sampler for while rendering the soundtrack. x is when it
 * was struck, y is its MIDI number, height is its gain. Nothing to the right of
 * the playhead is ever drawn, because nothing to the right of it has arrived —
 * that is the whole claim the product makes, and drawing a note early would
 * quietly break it.
 */
import { COLOR, machine, type Layout } from "../theme";
import { SCORE } from "../score.generated";

/** The range the pentatonic walk reaches across all six instruments. */
const MIDI_LOW = 26;
const MIDI_HIGH = 104;

export const ScoreStrip: React.FC<{
  readonly layout: Layout;
  readonly t: number;
  readonly opacity: number;
}> = ({ layout, t, opacity }) => {
  const { height, seconds, playhead } = layout.strip;
  const playheadX = layout.width * playhead;
  const pxPerSecond = playheadX / seconds;
  const lane = height - 92;

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: layout.safeBottom + 42,
        height,
        opacity,
        overflow: "hidden",
      }}
    >
      {SCORE.filter((note) => note.t <= t && note.t > t - seconds).map((note, i) => {
        const age = t - note.t;
        const pitch = (note.midi - MIDI_LOW) / (MIDI_HIGH - MIDI_LOW);
        const thickness = 4 + Math.min(1, note.gain / 2.6) * 22;
        // A note is at its brightest the instant it is struck and settles to a
        // mark, the same shape as the envelope playing underneath it.
        const strike = Math.max(0, 1 - age / 0.28);
        return (
          <div
            key={`${note.t}-${note.midi}-${i}`}
            style={{
              position: "absolute",
              left: playheadX - age * pxPerSecond,
              bottom: 52 + pitch * lane,
              width: (note.sub ? 74 : 20) + strike * 26,
              height: thickness,
              background: note.silent ? "transparent" : COLOR.mark,
              border: note.silent ? `2px solid ${COLOR.mark}` : "none",
              opacity: (note.silent ? 0.5 : 0.34 + strike * 0.66) * (1 - age / seconds) ** 0.6,
              boxShadow: strike > 0 && !note.silent ? `0 0 ${strike * 34}px ${COLOR.mark}` : "none",
            }}
          />
        );
      })}

      <div
        style={{
          position: "absolute",
          left: playheadX,
          bottom: 46,
          width: 2,
          height: lane + 14,
          background: COLOR.mark,
          opacity: 0.85,
        }}
      />

      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 40,
          height: 1,
          background: COLOR.foreground,
          opacity: 0.08,
        }}
      />

      <div
        style={{
          position: "absolute",
          left: layout.column.left,
          bottom: 4,
          font: `400 ${layout.label}px ${machine}`,
          color: COLOR.muted,
          letterSpacing: "0.04em",
        }}
      >
        {`${SCORE.filter((n) => n.t <= t).length} notes so far`}
      </div>
    </div>
  );
};
