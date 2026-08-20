/**
 * The last thing anyone sees, and the only card after the reply.
 *
 * The first cut printed the name and the address under each other, which is
 * saying "music to my ai" twice and calling the second one a link. There is one
 * line here, and the tag that ends its stream is what turns the name into the
 * address.
 *
 * The two halves are set in different roles on purpose, because they are
 * different kinds of thing. A name is the paper role, the way jass.gg sets its
 * h1. An address is a fact, and every factual thing in this identity — the
 * hostnames in the popup, the keycap, the stamp in the footer — is machine. So
 * the tag reformats the line: paper hands over to machine, hyphens materialise
 * in the gaps, and `.jass.gg` opens off the end. Monospace is what makes that
 * read as one object changing rather than two objects swapping, since a space
 * and a hyphen are the same advance and nothing has to move to make room.
 *
 * Then it gets selected. An underline was the obvious finish and it was wrong
 * twice over: jass.gg draws that on hover, and nobody is hovering, and the
 * descenders of `j` and `gg` sit straight on top of it. `::selection` is the
 * site's other lime job, it needs no clearance under the baseline, and a
 * highlighted address is what a person does a second before they copy it.
 *
 * Which means the ending is not timed to the music. It is the music: the rising
 * three notes that close a stream are the only thing that fires any of it.
 */
import { AbsoluteFill, Easing, Img, interpolate, staticFile } from "remotion";
import { COLOR, paper, machine, type Layout } from "../theme";
import type { Scene } from "../timeline";

const WORDMARK = ["music", "to", "my", "ai"] as const;
const ADDRESS = ".jass.gg";

/** `.jass.gg` is 8 monospace advances, and one advance is 0.6em. */
const ADDRESS_WIDTH = ADDRESS.length * 0.6;
/** The whole address, in advances, for fitting it to the frame. */
const ADDRESS_ADVANCES = WORDMARK.join("-").length + ADDRESS.length;

/** The address, mid-assembly. Drawn twice: once lime, once inked for the selection. */
const Address: React.FC<{
  readonly size: number;
  readonly t: number;
  readonly tag: number;
  readonly color: string;
}> = ({ size, t, tag, color }) => (
  <div
    style={{
      display: "flex",
      alignItems: "baseline",
      font: `500 ${size}px/1.35 ${machine}`,
      color,
      whiteSpace: "nowrap",
    }}
  >
    {WORDMARK.map((word, i) => (
      <span key={i} style={{ display: "flex", alignItems: "baseline" }}>
        {i === 0 ? null : (
          <span
            style={{
              display: "inline-block",
              width: "0.6em",
              textAlign: "center",
              opacity: interpolate(t, [tag + 0.2, tag + 0.42], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: Easing.bezier(0.16, 1, 0.3, 1),
              }),
            }}
          >
            -
          </span>
        )}
        {word}
      </span>
    ))}

    <span
      style={{
        display: "inline-block",
        overflow: "hidden",
        whiteSpace: "nowrap",
        width:
          interpolate(t, [tag + 0.35, tag + 0.85], [0, ADDRESS_WIDTH], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.bezier(0.16, 1, 0.3, 1),
          }) + "em",
      }}
    >
      {ADDRESS}
    </span>
  </div>
);

export const EndCard: React.FC<{
  readonly layout: Layout;
  readonly scene: Scene;
  /** Characters of the wordmark the stream has delivered. */
  readonly shown: number;
  readonly t: number;
}> = ({ layout, scene, shown, t }) => {
  // Everything past this point hangs off the tag, so the copy and the timing
  // cannot drift apart when the script changes.
  const tag = scene.endAt;
  const size = layout.slide;
  // Mono is wider than the serif at the same size, so the address is set to
  // whichever is smaller: a fixed step down, or whatever fits the safe area.
  const mono = Math.min(
    size * 0.7,
    (layout.width - layout.column.left * 2) / (ADDRESS_ADVANCES * 0.6),
  );

  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        <Img
          src={staticFile("icon.png")}
          style={{
            width: size * 1.05,
            height: size * 1.05,
            opacity: interpolate(t, [scene.start, scene.start + 0.35], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            }),
            translate: interpolate(
              t,
              [scene.start, scene.start + 0.6],
              ["0px 22px", "0px 0px"],
              {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
                easing: Easing.bezier(0.16, 1, 0.3, 1),
              },
            ),
          }}
        />

        <div
          style={{
            marginTop: size * 0.62,
            position: "relative",
            width: layout.width - layout.column.left * 2,
            height: size * 1.35,
          }}
        >
          {/* The name, arriving one Chunk at a time like everything else. */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              font: `400 ${size}px/1.35 ${paper}`,
              color: COLOR.mark,
              whiteSpace: "nowrap",
              opacity: interpolate(t, [tag, tag + 0.18], [1, 0], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              }),
            }}
          >
            {WORDMARK.join(" ").slice(0, shown)}
          </div>

          {/* The address it becomes. */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: interpolate(t, [tag, tag + 0.18], [0, 1], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              }),
            }}
          >
            <div style={{ position: "relative", width: "max-content" }}>
              <Address size={mono} t={t} tag={tag} color={COLOR.mark} />

              {/* The same line again, inked, revealed left to right by a box
                  that widens the way a drag does. */}
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  overflow: "hidden",
                  width:
                    interpolate(t, [tag + 0.95, tag + 1.5], [0, 100], {
                      extrapolateLeft: "clamp",
                      extrapolateRight: "clamp",
                      easing: Easing.bezier(0.3, 0.9, 0.4, 1),
                    }) + "%",
                }}
              >
                <div style={{ width: "max-content", background: COLOR.mark }}>
                  <Address size={mono} t={t} tag={tag} color={COLOR.onMark} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
