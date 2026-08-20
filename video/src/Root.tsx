import { Composition, Folder } from "remotion";
import { Film } from "./Film";
import { FPS, buildTimeline } from "./timeline";
import { SCORE_DURATION } from "./score.generated";

/**
 * The film is exactly as long as its soundtrack, tail included, so the last
 * tag's reverb is never cut off mid-decay.
 */
const durationInFrames = Math.ceil(Math.max(buildTimeline().duration, SCORE_DURATION) * FPS);

export const RemotionRoot: React.FC = () => {
  return (
    <Folder name="music-to-my-ai">
      <Composition
        id="Launch"
        component={Film}
        durationInFrames={durationInFrames}
        fps={FPS}
        width={1920}
        height={1080}
        defaultProps={{ format: "wide" as const }}
      />
      <Composition
        id="LaunchVertical"
        component={Film}
        durationInFrames={durationInFrames}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={{ format: "tall" as const }}
      />
    </Folder>
  );
};
