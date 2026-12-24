import { WHERE, type Kept, type Message, type Settings, type ToPopup } from "../src/extension/wire";

/**
 * Stands in for Chrome, so the extension's popup runs on the site as it is.
 * Loaded before popup.js, in the same frame. It only passes things along:
 * what's really on the other end is `pocket.ts`, once the page is ready.
 */
export interface Far {
  readonly here: string;
  readonly settings: Settings;
  readonly kept: Kept | null;
  change(s: Partial<Settings>): void;
  ask(m: Message): unknown;
  /** Someone wants to know when the settings change. */
  watch(fn: () => void): void;
  /** The popup has opened its line to the player. */
  open(tell: (m: ToPopup) => void): void;
}

let plug!: (f: Far) => void;
const far = new Promise<Far>((r) => (plug = r));
const never = { addListener(): void {} };
const mac = /Mac|iP/.test(navigator.platform);

const chrome = {
  runtime: {
    getURL: (path: string) => path,
    sendMessage: async (m: Message) => (await far).ask(m),
    connect: () => ({
      onMessage: { addListener: (fn: (m: ToPopup) => void) => void far.then((f) => f.open(fn)) },
      onDisconnect: never,
      // There's one page here and you're looking at it.
      postMessage(): void {},
    }),
    onMessage: never,
  },
  storage: {
    local: {
      get: async () => (await far).settings,
      set: async (s: Partial<Settings>) => (await far).change(s),
    },
    session: { get: async () => ({ kept: (await far).kept }) },
    onChanged: { addListener: (fn: (changes: object, area: string) => void) => void far.then((f) => f.watch(() => fn({}, "local"))) },
  },
  tabs: {
    query: async () => [{ id: 1 }],
    sendMessage: async (_: number, m: unknown) => (m === WHERE ? (await far).here : undefined),
    // Its one use is opening Chrome's own settings, and no page may.
    create: async () => {},
  },
  commands: { getAll: async () => [{ name: "toggle", shortcut: mac ? "⌥⇧M" : "Alt+Shift+M" }] },
  offscreen: {},
};

/* Chrome shuts a popup when you look away. A page only scrolls past this one, so: nobody looking, nothing drawn. */
const draw = window.requestAnimationFrame.bind(window);
let seen = false;
let waiting: FrameRequestCallback[] = [];
new IntersectionObserver((all) => {
  seen = all[all.length - 1]!.isIntersecting;
  if (seen) waiting.splice(0).forEach((f) => draw(f));
}).observe(document.documentElement);

Object.assign(window, { chrome, plug, requestAnimationFrame: (f: FrameRequestCallback) => (seen ? draw(f) : waiting.push(f)) });
