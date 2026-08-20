/**
 * The page the reply arrives on.
 *
 * A column of paper-role prose, bottom-anchored so the newest line always sits
 * in the same place and everything older drifts up under a soft mask — which is
 * what a chat scrolled to the bottom looks like, without measuring a single DOM
 * node. The caret is the only motion here that is not a Chunk landing, and it
 * runs only while a reply is arriving: the same rule the extension follows with
 * sound.
 */
import { interpolate, Easing } from "remotion";
import { COLOR, paper, machine, type Layout } from "../theme";
import { type Timeline, levelAt } from "../timeline";
import { runsAt, paragraphsOf, typedAt } from "../lib/text";

const Caret: React.FC<{ readonly t: number; readonly size: number }> = ({ t, size }) => (
  <span
    style={{
      display: "inline-block",
      width: size * 0.5,
      height: size * 1.05,
      marginLeft: size * 0.08,
      verticalAlign: -size * 0.15,
      background: COLOR.mark,
      opacity: t % 1 < 0.5 ? 1 : 0,
    }}
  />
);

export const ChatStage: React.FC<{
  readonly layout: Layout;
  readonly timeline: Timeline;
  readonly t: number;
}> = ({ layout, timeline, t }) => {
  const scene = timeline.scenes[0]!;
  const runs = runsAt(timeline, 0, t);
  const prompt = typedAt(timeline.prompt.text, timeline.prompt.t, timeline.prompt.cps, t);
  const streaming = t >= scene.start && t < scene.endAt;
  const muted = levelAt(timeline, t).muted;
  const popupAt = timeline.cues.find((c) => c.cue === "popup-in")?.t ?? scene.endAt;

  return (
    <div
      style={{
        position: "absolute",
        left: layout.column.left,
        width: layout.column.width,
        bottom: layout.column.bottom,
        height: layout.column.height,
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        overflow: "hidden",
        maskImage: "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.35) 8%, black 26%)",
        WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.35) 8%, black 26%)",
        // Three positions, in order: the cold open, which sits the prompt in
        // the middle of the frame; the reply's resting place; and, in the tall
        // cut only, a lift out of the way when the popup arrives underneath.
        translate: interpolate(
          t,
          [0, scene.start - 0.6, scene.start + 3.4, popupAt, popupAt + 0.8],
          [
            `0px ${layout.columnRest - 252}px`,
            `0px ${layout.columnRest - 252}px`,
            `0px ${layout.columnRest}px`,
            `0px ${layout.columnRest}px`,
            "0px 0px",
          ],
          {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.33, 1, 0.4, 1),
          },
        ),
      }}
    >
      <div
        style={{
          font: `400 ${layout.label}px ${machine}`,
          color: COLOR.muted,
          textTransform: "lowercase",
          letterSpacing: "0.04em",
        }}
      >
        you
      </div>
      <div
        style={{
          font: `400 ${layout.reply}px/1.5 ${paper}`,
          color: COLOR.foreground,
          marginTop: layout.reply * 0.16,
        }}
      >
        {prompt}
        {t < scene.start ? <Caret t={t} size={layout.reply} /> : null}
      </div>

      {t >= scene.start - 0.35 ? (
        <div
          style={{
            marginTop: layout.reply * 0.95,
            font: `400 ${layout.label}px ${machine}`,
            color: COLOR.muted,
            textTransform: "lowercase",
            letterSpacing: "0.04em",
          }}
        >
          ai
        </div>
      ) : null}

      {runs.map((run, i) => (
        <div key={i}>
          {paragraphsOf(run.text).map((paragraph, k, all) => (
            <div
              key={k}
              style={{
                marginTop: layout.reply * (i === 0 && k === 0 ? 0.35 : 0.62),
                font: `400 ${layout.reply}px/1.5 ${paper}`,
                color: COLOR.foreground,
                textWrap: "pretty",
              }}
            >
              {paragraph}
              {streaming && run.live && i === runs.length - 1 && k === all.length - 1 ? (
                <Caret t={t} size={layout.reply} />
              ) : null}
            </div>
          ))}
        </div>
      ))}

      {muted ? (
        <div
          style={{
            marginTop: layout.reply * 0.4,
            font: `400 ${layout.label}px ${machine}`,
            color: COLOR.mark,
            letterSpacing: "0.04em",
          }}
        >
          {"muted  ·  ⌘⇧M"}
        </div>
      ) : null}
    </div>
  );
};
