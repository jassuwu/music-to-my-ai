import { SETTINGS, type Settings } from "./wire";

/** The one place that knows how settings are stored. Not available to the player. */
export async function settings(): Promise<Settings> {
  let raw = await chrome.storage.local.get(null);
  if (!raw.moved) {
    raw = { ...fromFirst(await chrome.storage.sync.get(null)), ...raw, moved: true };
    await chrome.storage.local.set(raw);
  }
  return tidy(raw);
}

export const change = (s: Partial<Settings>): Promise<void> => chrome.storage.local.set(s);

export function onSettings(fn: (s: Settings) => void): void {
  chrome.storage.onChanged.addListener((_, area) => {
    if (area === "local") void settings().then(fn, () => {});
  });
}

/**
 * What version one kept, in sync storage: `instrument`, `volume`, `muted` and
 * `sites`. Read once. Its kalimba was what you got without choosing, so that
 * one becomes the orchestra; anything else was a choice.
 */
export function fromFirst(old: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof old.instrument === "string" && old.instrument !== "kalimba") out.sound = old.instrument;
  if (old.volume !== undefined) out.volume = old.volume;
  if (old.muted === true) out.on = false;
  if (typeof old.sites === "object" && old.sites) out.skip = Object.entries(old.sites).filter(([, on]) => on === false).map(([id]) => id);
  return out;
}

/** Whatever is in there, from any version, comes out usable. */
export function tidy(raw: Record<string, unknown>): Settings {
  const volume = typeof raw.volume === "number" && Number.isFinite(raw.volume) ? Math.min(1, Math.max(0, raw.volume)) : SETTINGS.volume;
  return {
    on: typeof raw.on === "boolean" ? raw.on : SETTINGS.on,
    volume,
    sound: typeof raw.sound === "string" ? raw.sound : SETTINGS.sound,
    over: raw.over === true,
    skip: Array.isArray(raw.skip) ? raw.skip.filter((x): x is string => typeof x === "string") : [],
  };
}
