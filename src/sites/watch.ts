import type { Arrival, End } from "../core/types";
import { CONTROL, whereIs } from "./place";

/**
 * Watches one page for text arriving. Everything the sites taught us
 * (tracker/tickets/0006 and 0017) lives here:
 *
 *  - Text grows through characterData on one site and new nodes on another.
 *    Watch both, and believe only the total: how much longer is the message?
 *  - One callback is one arrival per block, however many records it carries.
 *  - A message already on the page when we meet it is old news.
 *  - Buttons, tooltips and the box you type in are not the reply.
 *  - Frameworks throw a node away and put a longer one back. Same block.
 *
 * Any surprise ends in silence, never in an exception inside someone's page.
 */
export type State = "writing" | "done" | "unknown";

export interface Page {
  /** The reply being written, or the latest one. Null if there isn't one. */
  message(): Element | null;
  /** Is it still being written? `unknown` is a fine answer. */
  state(message: Element): State;
  /** Must something prove it's a stream before it's believed? */
  readonly guess: boolean;
}

export interface Handlers {
  /** A reply looks likely. Get ready. May come to nothing. */
  soon?(): void;
  begin(at: number): void;
  arrive(a: Arrival): void;
  end(at: number, how: End["how"]): void;
}

/** Don't look at the page more often than this. The first look is immediate. */
const GLANCE = 0.025;
/** Silence this long is an ending, when the page won't say. */
const PATIENCE = 2.6;
/** ...and this long when it says it's done. Late pieces do turn up. */
const SURE = 0.12;
/** A page that says it's still writing, and isn't, is believed for this long. */
const GIVE_UP = 600;
/** Growths needed, and the window, before a guess is believed. */
const PROOF = 3;
const PROOF_WINDOW = 2;
/** A new message this short is counted from its first letter. */
const FRESH = 400;

const TEXT = 3;

export class Watcher {
  private observer: MutationObserver | null = null;
  private message: Element | null = null;
  private length = 0;
  private shrunkAt = 0;
  private live = false;
  private lastGrowth = 0;
  private lastLook = -1;
  private look_: ReturnType<typeof setTimeout> | undefined;
  private check: ReturnType<typeof setTimeout> | undefined;
  private stopped = 0;
  private proof: number[] = [];
  private held: Arrival[] = [];
  private blockEl: Element | null = null;
  private blockId = 0;
  private met = new WeakSet<Element>();

  constructor(
    private readonly page: Page,
    private readonly on: Handlers,
    private readonly now: () => number = () => performance.now() / 1000,
  ) {}

  start(): () => void {
    const old = this.page.message();
    if (old) this.meet(old, false);
    this.observer = new MutationObserver((records) => this.safely(() => this.changed(records)));
    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      // The one attribute worth hearing about. Without the filter this is a flood.
      attributes: true,
      attributeFilter: ["data-is-streaming"],
    });
    const click = (e: Event): void => {
      const b = e.target instanceof Element ? e.target.closest("button, [role=button]") : null;
      if (b && /stop/i.test(`${b.getAttribute("aria-label")} ${b.getAttribute("data-testid")}`)) this.stopped = this.now();
    };
    const leave = (): void => this.finish("lost");
    document.addEventListener("click", click, true);
    window.addEventListener("pagehide", leave);
    return () => {
      this.observer?.disconnect();
      clearTimeout(this.check);
      clearTimeout(this.look_);
      document.removeEventListener("click", click, true);
      window.removeEventListener("pagehide", leave);
      this.finish("lost");
    };
  }

  /** Look now. A hidden tab's own timers can't be relied on, so someone else keeps time. */
  nudge(): void {
    this.safely(() => (this.look_ ? this.look() : this.settle()));
  }

  private safely(fn: () => void): void {
    try {
      fn();
    } catch {
      this.finish("lost");
    }
  }

  private changed(records: readonly MutationRecord[]): void {
    const attribute = records.some((r) => r.type === "attributes");
    if (!attribute && !records.some((r) => matters(r))) return;
    const wait = GLANCE - (this.now() - this.lastLook);
    if (wait <= 0) this.look();
    else this.look_ ??= setTimeout(() => this.safely(() => this.look()), wait * 1000);
  }

  private look(): void {
    clearTimeout(this.look_);
    this.look_ = undefined;
    const at = this.now();
    this.lastLook = at;
    const message = this.page.message();
    if (!message) return;
    if (message !== this.message) this.meet(message, true);

    const length = lengthOf(message);
    if (length > this.length) {
      const text = tail(message, length - this.length);
      this.length = length;
      this.shrunkAt = 0;
      this.grew(message, text, at);
    } else if (length < this.length) {
      // Markers being swallowed, or a node on its way back. If it stays short,
      // the reply really was replaced.
      this.shrunkAt ||= at;
      if (!this.live) this.proof = [];
      if (at - this.shrunkAt > 0.3 || length < this.length * 0.2) {
        this.length = length;
        this.shrunkAt = 0;
      }
    }
    this.settle();
  }

  private meet(message: Element, arriving: boolean): void {
    if (this.live) this.finish("lost");
    this.message = message;
    this.proof = [];
    this.held = [];
    this.shrunkAt = 0;
    const length = lengthOf(message);
    const fresh = arriving && !this.met.has(message) && length < FRESH && this.page.state(message) !== "done";
    this.met.add(message);
    this.length = fresh ? 0 : length;
    if (arriving && this.page.state(message) !== "done") this.on.soon?.();
  }

  private grew(message: Element, pieces: readonly { text: string; el: Element }[], at: number): void {
    const arrivals: Arrival[] = [];
    for (const { text, el } of pieces) {
      const w = whereIs(el, message);
      if (w.block !== this.blockEl) {
        // Same block, new element: the old one was thrown away mid-sentence.
        const replaced = this.blockEl !== null && !this.blockEl.isConnected && arrivals.length === 0 && this.live;
        if (!replaced) this.blockId++;
        this.blockEl = w.block;
      }
      const last = arrivals[arrivals.length - 1];
      if (last && last.block === this.blockId) arrivals[arrivals.length - 1] = { ...last, text: last.text + text };
      else arrivals.push({ at, text, place: w.place, block: this.blockId, level: w.level, ordinal: w.ordinal });
    }
    if (arrivals.length === 0) return;
    this.lastGrowth = at;

    if (!this.live) {
      if (this.page.state(message) === "done") return;
      if (this.page.guess) {
        this.proof = [...this.proof.filter((t) => at - t < PROOF_WINDOW), at];
        this.held.push(...arrivals);
        if (this.proof.length < PROOF) return;
      }
      this.live = true;
      this.stopped = 0;
      this.on.begin(at);
      // What it took to be sure is owed to the listener, all at once.
      for (const a of this.held) this.on.arrive({ ...a, at });
      const owed = this.held.length > 0;
      this.held = [];
      if (owed) return;
    }
    for (const a of arrivals) this.on.arrive(a);
  }

  /** Is it over? Asked after every look and on a timer in between. */
  private settle(): void {
    clearTimeout(this.check);
    if (!this.live || !this.message) return;
    const quiet = this.now() - this.lastGrowth;
    const state = this.message.isConnected ? this.page.state(this.message) : "done";
    const need = this.stopped > 0 ? 0.3 : state === "done" ? SURE : state === "writing" ? GIVE_UP : PATIENCE;
    if (quiet >= need) {
      this.finish(this.stopped > 0 ? "stopped" : this.message.isConnected ? "done" : "lost");
      return;
    }
    this.check = setTimeout(() => this.safely(() => this.settle()), Math.min(400, (need - quiet) * 1000 + 5));
  }

  private finish(how: End["how"]): void {
    clearTimeout(this.check);
    if (!this.live) return;
    this.live = false;
    this.stopped = 0;
    this.proof = [];
    try {
      this.on.end(this.now(), how);
    } catch {
      /* the extension was reloaded under us; nothing left to tell */
    }
  }
}

/** Could this record be text arriving? Cheap, because most of them aren't. */
function matters(r: MutationRecord): boolean {
  const el = r.target.nodeType === TEXT ? r.target.parentElement : (r.target as Element);
  return el !== null && !el.closest?.(CONTROL);
}

/** How much reply there is, leaving out the buttons. */
function lengthOf(message: Element): number {
  let n = message.textContent?.length ?? 0;
  for (const c of message.querySelectorAll(CONTROL)) {
    if (!c.parentElement?.closest(CONTROL) || !message.contains(c.parentElement.closest(CONTROL))) n -= c.textContent?.length ?? 0;
  }
  return n;
}

/** The last `n` characters of a message, in order, each with the element it sits in. */
function tail(message: Element, n: number): { text: string; el: Element }[] {
  const out: { text: string; el: Element }[] = [];
  const walk = document.createTreeWalker(message, 4 /* text */);
  let node: Node | null = message;
  while (node.lastChild) node = node.lastChild;
  if (node.nodeType !== TEXT) {
    walk.currentNode = node;
    node = walk.previousNode();
  } else walk.currentNode = node;
  while (node && n > 0) {
    const el = node.parentElement!;
    const outer = el.closest(CONTROL);
    if (!outer || !message.contains(outer)) {
      const text = node.textContent ?? "";
      const take = text.slice(Math.max(0, text.length - n));
      n -= take.length;
      if (take) out.push({ text: take, el });
    }
    node = walk.previousNode();
  }
  return out.reverse();
}
