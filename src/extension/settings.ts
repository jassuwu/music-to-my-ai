import { CHOICES } from "../directions";
import { SETTINGS, type Settings } from "./wire";

/** The one place that knows how settings are stored. Not available to the player. */
export async function settings(): Promise<Settings> {
  return tidy(await chrome.storage.local.get(null));
}

export const change = (s: Partial<Settings>): Promise<void> => chrome.storage.local.set(s);

export function onSettings(fn: (s: Settings) => void): void {
  chrome.storage.onChanged.addListener((_, area) => {
    if (area === "local") void settings().then(fn);
  });
}

/** Whatever is in there, from any version, comes out usable. */
export function tidy(raw: Record<string, unknown>): Settings {
  const known = CHOICES.some((d) => d.id === raw.sound);
  const volume = typeof raw.volume === "number" && Number.isFinite(raw.volume) ? Math.min(1, Math.max(0, raw.volume)) : SETTINGS.volume;
  return {
    on: typeof raw.on === "boolean" ? raw.on : SETTINGS.on,
    volume,
    sound: known ? (raw.sound as string) : CHOICES[0]!.id,
    away: raw.away === true,
    skip: Array.isArray(raw.skip) ? raw.skip.filter((x): x is string => typeof x === "string") : [],
  };
}
