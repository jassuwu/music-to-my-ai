/**
 * One number per conversation, so a conversation can keep its key.
 *
 * There are only 256 of them. A finer number would work as a fingerprint:
 * anyone holding it and your history could say which conversation it was. This
 * way plenty of your conversations share every number there is.
 */
export function seedOf(path: string): number {
  let h = 2166136261;
  for (let i = 0; i < path.length; i++) h = Math.imul(h ^ path.charCodeAt(i), 16777619);
  return spread((h ^ (h >>> 8) ^ (h >>> 16) ^ (h >>> 24)) & 255);
}

/** 0-255, well apart, for whoever does arithmetic on it. */
const spread = (n: number): number => Math.imul(n + 1, 2654435761) >>> 0;

/** Does this address belong to one conversation? "/new" and "/" don't, yet. */
const NAMED = /[0-9a-f]{8}|\d{4}|[\w-]{16}/i;

/** Gives out seeds. Knows that a new chat gets its address after it starts talking. */
export class Seeds {
  private readonly known = new Map<string, number>();
  private unnamed: number | null = null;

  begin(path: string): number {
    this.unnamed = null;
    if (NAMED.test(path)) return this.known.get(path) ?? seedOf(path);
    return (this.unnamed = spread(Math.floor(Math.random() * 256)));
  }

  /** The reply finished where it started. If the address has changed, that's its name. */
  finished(path: string): void {
    if (this.unnamed !== null && NAMED.test(path)) this.known.set(path, this.unnamed);
    this.unnamed = null;
  }
}
