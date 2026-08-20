/**
 * The film.
 *
 * One soundtrack, rendered ahead of time by running the extension over
 * `timeline.ts` (see score/render-score.ts), and a picture built from the same
 * timeline. Nothing here is timed against the audio by ear — there is only one
 * clock, in seconds, and both halves read it.
 *
 * The camera is the only thing in the project that is hand-timed, and even it
 * hangs its keyframes off events in the timeline rather than off numbers, so
 * changing the script moves the camera with it.
 */
import { AbsoluteFill, interpolate, Easing, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Audio } from "@remotion/media";
import { COLOR, layoutFor, type Format } from "./theme";
import { buildTimeline } from "./timeline";
import { runsAt } from "./lib/text";
import { impactAt } from "./lib/impact";
import { ChatStage } from "./scenes/ChatStage";
import { ScoreStrip } from "./scenes/ScoreStrip";
import { Popup } from "./scenes/Popup";
import { EndCard } from "./scenes/EndCard";
import { FilmLook } from "./scenes/FilmLook";

export const Film: React.FC<{ readonly format: Format }> = ({ format }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const layout = layoutFor(format);
  const timeline = buildTimeline();
  const reply = timeline.scenes[0]!;
  const popupAt = timeline.cues.find((c) => c.cue === "popup-in")?.t ?? reply.endAt;
  const card = timeline.scenes.find((s) => s.index > 0 && t >= s.start);
  const lastTag = timeline.ends[timeline.ends.length - 1]?.t ?? timeline.duration;
  const impact = impactAt(t);

  return (
    <AbsoluteFill style={{ backgroundColor: COLOR.background }}>
      <Audio src={staticFile("score.wav")} />

      <AbsoluteFill
        name="Camera"
        style={{
          // Push out of the cold open, hold, kick on the flush, settle for the
          // popup. Plus a drift slow enough to read as a hand rather than a
          // wobble.
          scale:
            interpolate(
              t,
              [0, reply.start, popupAt, popupAt + 0.9, reply.endAt - 1.4, reply.endAt - 0.6],
              [1.055, 1.04, 1.014, 1.06, 1.06, 1.0],
              {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: Easing.bezier(0.22, 1, 0.32, 1),
                output: "perceptual-scale",
              },
            ) +
            impact * 0.006,
          // The push toward the popup is the only translate with a reason: the
          // controls are 13px objects blown up, and a viewer has to be able to
          // read which one just moved.
          translate: `${
            interpolate(t, [popupAt, popupAt + 0.9, reply.endAt - 1.4, reply.endAt - 0.6], [0, layout.popupPush, layout.popupPush, 0], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.22, 1, 0.32, 1),
            }) +
            Math.sin(t * 0.107) * 9 +
            Math.sin(t * 21.3) * impact * 4
          }px ${Math.cos(t * 0.081) * 7}px`,
        }}
      >
        <AbsoluteFill
          name="Reply"
          style={{
            // The tag that ends the reply is what cuts to the first slide, the
            // same tag that switches every slide after it.
            opacity: interpolate(t, [reply.endAt + 0.02, reply.endAt + 0.4], [1, 0], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.4, 0, 0.9, 0.4),
            }),
            translate: interpolate(t, [reply.endAt, reply.endAt + 0.5], ["0px 0px", "0px -46px"], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.bezier(0.4, 0, 0.9, 0.4),
            }),
          }}
        >
          <ChatStage layout={layout} timeline={timeline} t={t} />
          <Popup layout={layout} timeline={timeline} t={t} />
        </AbsoluteFill>

        {card ? (
          <EndCard
            layout={layout}
            scene={card}
            shown={
              runsAt(timeline, card.index, t)
                .map((run) => run.text)
                .join("").length
            }
            t={t}
          />
        ) : null}

        {/* The roll outlives the reply: the tags that switch the slides are
            notes too, and they land on it like everything else. */}
        <ScoreStrip
          layout={layout}
          t={t}
          opacity={interpolate(
            t,
            [reply.start - 0.4, reply.start + 0.5, popupAt, popupAt + 0.5, reply.endAt, reply.endAt + 0.6, lastTag, lastTag + 0.7],
            [0, 1, 1, 0.42, 0.42, 0.32, 0.32, 0],
            { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
          )}
        />
      </AbsoluteFill>

      <FilmLook layout={layout} t={t} impact={impact} />
    </AbsoluteFill>
  );
};
