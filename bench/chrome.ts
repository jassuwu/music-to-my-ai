/**
 * A Chrome made of iframes, for the parts of the extension API this uses.
 * It keeps the behaviours that bite: messages are copies and arrive later,
 * ports die with either end, the player is closed after half a minute of
 * quiet, and storage tells everyone but answers nobody.
 *
 * It isn't Chrome. What it can't show: autoplay rules for the hidden page, a
 * sleeping service worker, and how a hidden tab's timers slow down.
 */
type Fn = (...a: any[]) => any;
class Signal {
  private readonly fns = new Set<Fn>();
  addListener = (f: Fn): void => void this.fns.add(f);
  removeListener = (f: Fn): void => void this.fns.delete(f);
  hasListeners = (): boolean => this.fns.size > 0;
  tell(...a: unknown[]): unknown[] {
    return [...this.fns].map((f) => f(...a));
  }
}
export type Kind = "content" | "player" | "background" | "popup";
interface Ctx {
  kind: Kind;
  tab?: number;
  id: string;
  onMessage: Signal;
  onConnect: Signal;
  onStorage: Signal;
  ports: Set<{ disconnect(): void }>;
}
const copy = <T>(x: T): T => (x === undefined ? x : structuredClone(x));
const soon = (f: () => void): void => void setTimeout(f, 0);

export class Host {
  readonly contexts = new Set<Ctx>();
  readonly store = { local: {} as Record<string, unknown>, session: {} as Record<string, unknown> };
  readonly tabs = new Map<number, { audible: boolean; muted: boolean }>();
  readonly onUpdated = new Signal();
  readonly onRemoved = new Signal();
  readonly onCommand = new Signal();
  front = 0;
  badge = "";
  /** Every message that crosses between parts goes past here. */
  spy: (m: unknown) => void = () => {};
  openPlayer: () => Promise<void> = async () => {};
  closePlayer: () => void = () => {};

  make(kind: Kind, tab?: number): any {
    const ctx: Ctx = { kind, tab, id: `${kind}${tab ?? ""}`, onMessage: new Signal(), onConnect: new Signal(), onStorage: new Signal(), ports: new Set() };
    this.contexts.add(ctx);
    const host = this;
    const ask = (to: Ctx[], m: unknown): Promise<unknown> =>
      new Promise((resolve, reject) => {
        const body = copy(m);
        host.spy(body);
        soon(() => {
          let answered = false;
          let will = false;
          const reply = (x: unknown): void => {
            if (answered) return;
            answered = true;
            const c = copy(x);
            soon(() => resolve(c));
          };
          if (to.length === 0) return reject(new Error("Could not establish connection. Receiving end does not exist."));
          for (const c of to) if (c.onMessage.tell(copy(body), { tab: tab === undefined ? undefined : { id: tab } }, reply).includes(true)) will = true;
          if (!will) reply(undefined);
        });
      });
    const area = (name: "local" | "session"): any => ({
      get: async (keys: string | string[] | null) => {
        const all = host.store[name];
        if (keys === null) return copy(all);
        return copy(Object.fromEntries([keys].flat().filter((k) => k in all).map((k) => [k, all[k]])));
      },
      set: async (v: Record<string, unknown>) => {
        const changes = Object.fromEntries(Object.entries(copy(v)).map(([k, newValue]) => [k, { oldValue: host.store[name][k], newValue }]));
        Object.assign(host.store[name], copy(v));
        soon(() => host.contexts.forEach((c) => c.onStorage.tell(changes, name)));
      },
    });
    const api: any = {
      runtime: {
        id: "bench",
        lastError: undefined,
        getURL: (p: string) => `/ext/${p}`,
        sendMessage: (m: unknown) => ask([...host.contexts].filter((c) => c !== ctx && c.kind !== "content" && c.onMessage.hasListeners()), m),
        onMessage: ctx.onMessage,
        onConnect: ctx.onConnect,
        connect: ({ name }: { name: string }) => host.join(ctx, [...host.contexts].filter((c) => c !== ctx && c.kind !== "content" && c.onConnect.hasListeners()), name),
        getContexts: async () => [...host.contexts].filter((c) => c.kind === "player").map(() => ({})),
        ContextType: { OFFSCREEN_DOCUMENT: "OFFSCREEN_DOCUMENT" },
        onStartup: new Signal(),
        onInstalled: new Signal(),
      },
    };
    if (kind !== "player") {
      api.storage = { local: area("local"), ...(kind === "content" ? {} : { session: area("session") }), onChanged: ctx.onStorage };
    }
    if (kind === "background" || kind === "popup") {
      api.offscreen = { Reason: { AUDIO_PLAYBACK: "AUDIO_PLAYBACK" }, createDocument: () => host.openPlayer() };
      api.tabs = {
        query: async (q: { audible?: boolean; active?: boolean }) =>
          q.audible ? [...host.tabs].filter(([, t]) => t.audible).map(([id, t]) => ({ id, mutedInfo: { muted: t.muted } })) : [{ id: host.front }],
        sendMessage: (id: number, m: unknown) => ask([...host.contexts].filter((c) => c.tab === id), m),
        onUpdated: host.onUpdated,
        onRemoved: host.onRemoved,
      };
      api.commands = { onCommand: host.onCommand, getAll: async () => [{ name: "toggle", shortcut: "⇧⌘M" }] };
      api.action = { setBadgeText: async ({ text }: { text: string }) => void (host.badge = text), setBadgeBackgroundColor: async () => {} };
    }
    return api;
  }

  /** A context went away: its page closed. */
  drop(kind: Kind, tab?: number): void {
    for (const c of [...this.contexts]) {
      if (c.kind !== kind || c.tab !== tab) continue;
      this.contexts.delete(c);
      c.ports.forEach((p) => p.disconnect());
    }
  }

  private join(from: Ctx, to: Ctx[], name: string): any {
    const make = (owner: Ctx): any => ({ name, onMessage: new Signal(), onDisconnect: new Signal(), sender: { tab: from.tab === undefined ? undefined : { id: from.tab } }, owner });
    const a = make(from);
    const ends = to.map(make);
    let open = true;
    const shut = (by: unknown): void => {
      if (!open) return;
      open = false;
      soon(() => [a, ...ends].filter((p) => p !== by).forEach((p) => p.onDisconnect.tell(p)));
    };
    const post = (targets: any[]) => (m: unknown) => {
      if (!open) throw new Error("Attempting to use a disconnected port object");
      const c = copy(m);
      this.spy(c);
      soon(() => open && targets.forEach((t) => t.onMessage.tell(copy(c), t)));
    };
    a.postMessage = post(ends);
    a.disconnect = () => shut(a);
    from.ports.add(a);
    for (const e of ends) {
      e.postMessage = post([a]);
      e.disconnect = () => shut(e);
      e.owner.ports.add(e);
    }
    soon(() => (ends.length ? ends.forEach((e) => e.owner.onConnect.tell(e)) : shut(null)));
    return a;
  }
}
