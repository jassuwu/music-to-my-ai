/**
 * The toolbar popup, rebuilt at video scale.
 *
 * Structure and tokens come straight from `src/popup/popup.html`: four groups
 * of controls, no wordmark, no widget of its own, separated by space rather
 * than by rules. What is on is simply darker than what is off — no badge, no
 * highlight, no second colour. The one thing redrawn rather than reused is the
 * native control glyph, because a real checkbox is a font-size-sized OS
 * drawing and this has to survive being 2.4× and re-encoded.
 */
import { interpolate, Easing } from "remotion";
import { COLOR, machine, type Layout } from "../theme";
import { INSTRUMENTS } from "../../../src/instruments";
import { SITES } from "../../../src/sites";
import { type Timeline, since, levelAt, sliderAt, focusAt, pickAt } from "../timeline";

/** 240px body, 13px/1.5 mono, 14px gutters — the popup's own measurements. */
const BASE_WIDTH = 240;

const Box: React.FC<{ readonly on: boolean; readonly round: boolean }> = ({ on, round }) => (
  <div
    style={{
      width: 13,
      height: 13,
      flexShrink: 0,
      borderRadius: round ? 13 : 0,
      background: on ? COLOR.mark : "transparent",
      border: on ? "none" : `1.5px solid ${COLOR.muted}`,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
    }}
  >
    {on && round ? (
      <div style={{ width: 5, height: 5, borderRadius: 5, background: COLOR.onMark }} />
    ) : null}
    {on && !round ? (
      <div
        style={{
          width: 7,
          height: 3.5,
          borderLeft: `2px solid ${COLOR.onMark}`,
          borderBottom: `2px solid ${COLOR.onMark}`,
          rotate: "-45deg",
          marginTop: -2,
        }}
      />
    ) : null}
  </div>
);

export const Popup: React.FC<{
  readonly layout: Layout;
  readonly timeline: Timeline;
  readonly t: number;
}> = ({ layout, timeline, t }) => {
  const shown = since(timeline, "popup-in", t);
  if (shown === undefined) return null;

  // Both controls read the same events that automate the master gain in the
  // soundtrack, so the knob is where it is because of the level, not beside it.
  const muted = levelAt(timeline, t).muted;
  const slider = sliderAt(timeline, t);

  /* One group at a time is the one being changed. Everything else steps back to
     the muted foreground, which is the same "what is on is darker than what is
     off" rule the popup already runs on, applied a group at a time. */
  const focus = focusAt(timeline, t);
  const pick = pickAt(timeline, t);
  const lit = (group: string) => (focus === undefined || focus === group ? 1 : 0.34);


  return (
    <div
      style={{
        position: "absolute",
        left: layout.popup.left,
        top: layout.popup.top,
        width: BASE_WIDTH,
        transformOrigin: "top left",
        scale: interpolate(shown, [0, 0.55], [0.94, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.16, 1, 0.3, 1),
          output: "perceptual-scale",
        }) * layout.popup.scale,
        translate: interpolate(shown, [0, 0.6], ["46px 0px", "0px 0px"], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.bezier(0.16, 1, 0.3, 1),
        }),
        opacity: interpolate(shown, [0, 0.35], [0, 1], { extrapolateRight: "clamp" }),
        padding: "14px 0",
        background: COLOR.background,
        color: COLOR.foreground,
        font: `400 13px/1.5 ${machine}`,
        textTransform: "lowercase",
        boxShadow: "0 24px 70px rgba(0,0,0,0.8)",
      }}
    >
      <div style={{ padding: "0 14px", opacity: lit("voices") }}>
        {INSTRUMENTS.map((inst) => {
          const selected = pick.instrument === inst.id;
          return (
            <div
              key={inst.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "2px 0",
                color: selected ? COLOR.foreground : COLOR.muted,
              }}
            >
              <Box on={selected} round />
              {inst.label.toLowerCase()}
              {selected && pick.since < 4 ? (
                /* auditionNotes plays three, 0.13s apart. Three marks, lighting
                   in the order they sound, so the row does the thing the ear is
                   doing rather than sitting there with a static glyph. */
                <span style={{ marginLeft: "auto", display: "flex", gap: 3 }}>
                  {[0, 1, 2].map((k) => (
                    <span
                      key={k}
                      style={{
                        width: 4,
                        height: 4 + k * 3,
                        alignSelf: "flex-end",
                        background: COLOR.mark,
                        opacity: interpolate(
                          pick.since,
                          [k * 0.13, k * 0.13 + 0.06, k * 0.13 + 0.9],
                          [0.18, 1, 0.35],
                          { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
                        ),
                      }}
                    />
                  ))}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>

      <div style={{ padding: "0 14px", marginTop: 16, display: "flex", alignItems: "center", gap: 8, opacity: lit("volume") }}>
        volume
        <div style={{ flex: 1, position: "relative", height: 13 }}>
          <div style={{ position: "absolute", top: 5.5, left: 0, right: 0, height: 2, background: COLOR.muted, opacity: 0.5 }} />
          <div style={{ position: "absolute", top: 5.5, left: 0, width: `${slider * 100}%`, height: 2, background: COLOR.mark }} />
          <div style={{ position: "absolute", top: 0, left: `calc(${slider * 100}% - 6px)`, width: 12, height: 12, borderRadius: 12, background: COLOR.mark }} />
        </div>
      </div>

      <div style={{ padding: "0 14px", marginTop: 16, opacity: lit("sites") }}>
        {SITES.map((site, i) => (
          <div
            key={site.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "2px 0",
              color: COLOR.foreground,
              // Opening a popup shows everything in it at once, so the rows
              // stagger off the popup's own arrival rather than off the word
              // "site" being said — waiting for the cue left a hole where they
              // already occupied space.
              opacity: interpolate(shown, [0.1 + i * 0.03, 0.28 + i * 0.03], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              }),
            }}
          >
            <Box on round={false} />
            {site.host}
          </div>
        ))}
      </div>

      <div
        style={{
          padding: "0 14px",
          marginTop: 16,
          display: "flex",
          alignItems: "center",
          gap: 8,
          color: muted ? COLOR.foreground : COLOR.muted,
          opacity: lit("mute"),
        }}
      >
        <Box on={muted} round={false} />
        mute
        <span style={{ marginLeft: "auto", fontSize: 11, color: COLOR.muted, textTransform: "none" }}>⌘⇧M</span>
      </div>
    </div>
  );
};
