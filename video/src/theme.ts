/**
 * jass.gg's tokens, the same set the popup and the landing page run on.
 *
 * Two neutrals and a quieter one, the invariant lime for marks and fills only,
 * and no border token because nothing in this identity has a border. The video
 * takes the dark side of `light-dark()` and stays there; a film does not have a
 * colour scheme to follow.
 */
import { loadFont as loadPaper } from "@remotion/google-fonts/Baskervville";
import { loadFont as loadMachine } from "@remotion/google-fonts/GeistMono";

export const COLOR = {
  background: "#0a0a0a",
  foreground: "#fafafa",
  muted: "#a1a1a1",
  /**
   * #d4fd80 — the one colour that does not theme, on the site or here. It is
   * allowed to fill and to rule, never to be body text.
   */
  mark: "#d4fd80",
  onMark: "#0a0a0a",
} as const;

/**
 * The site ships no font file on purpose and falls back to the system's serif
 * and mono. A video has no such budget, so both roles load the real faces:
 * Baskervville is jass.gg's paper role, and Geist Mono stands in for the SF
 * Mono the popup asks for first.
 */
export const paper = loadPaper("normal", { weights: ["400"], subsets: ["latin"] }).fontFamily;
export const machine = loadMachine("normal", {
  weights: ["400", "500"],
  subsets: ["latin"],
}).fontFamily;

export type Format = "wide" | "tall";

export interface Layout {
  readonly format: Format;
  readonly width: number;
  readonly height: number;
  /** The conversation column. */
  readonly column: { left: number; width: number; bottom: number; height: number };
  readonly reply: number;
  readonly label: number;
  /** The piano roll along the bottom. */
  readonly strip: { height: number; seconds: number; playhead: number };
  /** The toolbar popup, at its resting position. */
  readonly popup: { left: number; top: number; scale: number };
  /** How far the camera slides while the popup has the frame's attention. */
  readonly popupPush: number;
  readonly slide: number;
  /** Clearance for the letterbox bar, so nothing important sits under it. */
  readonly safeBottom: number;
  /**
   * Where the column sits before the popup needs the room. Zero in the wide
   * cut, where the popup sits beside the reply. In the tall cut the popup sits
   * under it, so until it arrives the column drops into the space it will take
   * rather than leaving 700px of empty frame under the last line.
   */
  readonly columnRest: number;
}

export const layoutFor = (format: Format): Layout =>
  format === "wide"
    ? {
        format,
        width: 1920,
        height: 1080,
        column: { left: 186, width: 1000, bottom: 292, height: 720 },
        reply: 52,
        label: 22,
        strip: { height: 196, seconds: 7.5, playhead: 0.86 },
        popup: { left: 1336, top: 112, scale: 1.85 },
        popupPush: -44,
        slide: 104,
        safeBottom: 44,
        columnRest: 0,
      }
    : {
        format,
        width: 1080,
        height: 1920,
        column: { left: 96, width: 888, bottom: 940, height: 900 },
        reply: 50,
        label: 22,
        strip: { height: 200, seconds: 5.5, playhead: 0.86 },
        popup: { left: 354, top: 1000, scale: 1.55 },
        popupPush: 0,
        slide: 92,
        safeBottom: 0,
        columnRest: 452,
      };
