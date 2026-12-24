/**
 * Where it runs. The popup, the defaults and the adapters all come from this
 * list; `bun run check` fails if manifest.json disagrees with it.
 */
export interface Site {
  readonly id: string;
  /** The one address it answers on. The rest redirect to it, or aren't it. */
  readonly host: string;
}

/** Built from watching the real page. */
export const TUNED: readonly Site[] = [
  { id: "claude", host: "claude.ai" },
  { id: "chatgpt", host: "chatgpt.com" },
];

/** Read by a careful guess: something has to stream before it's believed. */
export const GUESSED: readonly Site[] = [
  { id: "gemini", host: "gemini.google.com" },
  { id: "deepseek", host: "chat.deepseek.com" },
  { id: "grok", host: "grok.com" },
  { id: "perplexity", host: "www.perplexity.ai" },
  { id: "mistral", host: "chat.mistral.ai" },
  { id: "t3", host: "t3.chat" },
  { id: "chatjimmy", host: "chatjimmy.ai" },
];

export const SITES: readonly Site[] = [...TUNED, ...GUESSED];

export const siteFor = (hostname: string): Site | undefined => SITES.find((s) => hostname === s.host);
