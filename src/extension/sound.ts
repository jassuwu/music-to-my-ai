import { CHOICES } from "../directions";
import type { Settings } from "./wire";

/** What to play it with. Apart from settings.ts because it brings every direction with it. */
export const soundOf = (s: Pick<Settings, "sound"> | null): string => (CHOICES.find((d) => d.id === s?.sound) ?? CHOICES[0]!).id;
