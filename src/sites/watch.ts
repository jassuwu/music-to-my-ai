import type { Arrival, End } from "../core/types";
import { CONTROL, isStop, whereIs } from "./place";

/**
 * Watches one page for text arriving. Everything the sites taught us
 * (tracker/tickets/0006 and 0017, test/watch.test.ts) lives here:
 *
 *  - Text grows through characterData on one site and new nodes on another.
 *    Believe only the total: how much longer is the reply? Then look for the
 *    new part among the nodes that changed, not at the end.
 *  - One callback is one arrival per block, however many records it carries.
 *  - A reply already on the page when we meet it is old news.
 *  - Buttons, tooltips and the box you type in are not the reply.
 *  - Frameworks throw things away and put longer ones back: a word, a
 *    paragraph, the whole message. Same reply.
 *  - A reply is written forwards. Text landing behind the pen is the page
 *    tidying up: a panel opening, a step changing its label.
 *  - Follow one reply until it's over.
 *
 * Any surprise ends in silence, never in an exception inside someone's page.
 */
export type State = "writing" | "done" | "unknown";

export interface Page {
  /** Every reply on the page, oldest first. */
  replies(): ArrayLike<Element>;
  /** Is this one still being written? `unknown` is a fine answer. */
  state(reply: Element): State;
  /** Has it been asked something? True from the moment you press send, where a page shows it. */
  busy(): boolean;
  /** Built from watching the real page, so "writing" can be taken at its word. */
  readonly sure: boolean;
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
/** A look means counting the reply, and a long one takes longer to count. This much of the time may go on it, within reason. */
const COUNTING = 0.025;
const LONGEST = 0.25;
/** The page says it's done. Late pieces do turn up. */
const SURE = 0.12;
/** It had a way to stop it, and now it hasn't. chatgpt's blinks, so wait out a blink. */
const GONE = 2.5;
/** The page won't say either way. A false ending resolves the music; a late one only waits. */
const PATIENCE = 6;
/** A page that says it's writing, and isn't, is believed for this long. Tools can take minutes. */
const GIVE_UP = 600;
/** The reply vanished. It may be back in a longer version of itself. */
const GRACE = 0.4;
/** Quiet this long, and something newer on the page may be the reply now. */
const LULL = 1.5;
/** Looking for a newer reply may take this share of the time and no more. */
const SHARE = 0.03;
/** Growths needed, and the window, before a page that isn't sure is believed. */
const PROOF = 3;
const PROOF_WINDOW = 2;
/** A reply that first shows up shorter than this is counted from its first letter. */
const FRESH = 400;
const FRESH_SURE = 4000;
/** While the pen is moving, text behind it doesn't count. */
const MOVING = 1;
/** Enough of the beginning to know a reply again when it's been put back. */
const OPENING = 24;
/** And enough to say it isn't another one that starts the same way. */
const START = 200;
/** How many that went away are remembered. */
const GONE_BY = 64;

const TEXT = 3;
const BEFORE = 2; // Node.DOCUMENT_POSITION_PRECEDING
const AROUND = 8; // Node.DOCUMENT_POSITION_CONTAINS

export class Watcher {
  private observer: MutationObserver | null = null;
  private reply: Element | null = null;
  private live = false;
  private length = 0;
  private opening = "";
  private shrunk: { at: number; from: number; opening: string } | null = null;
  /** Everything that changed inside the reply since the last look. */
  private changedNodes = new Set<Node>();
  /** How much of each text node has been told. */
  private told = new WeakMap<Node, number>();
  /** Something was added outside the reply: there may be a newer one. */
  private elsewhere = false;
  private busy = false;
  private met = new WeakSet<Element>();
  private lastGrowth = 0;
  private lastLook = -1;
  private lastScan = -1;
  private scanCost = 0;
  private lookCost = 0;
  /** Replies that went away, and how much of each is old news. */
  private before: (Gone & { live: boolean })[] = [];
  private goneAt = 0;
  private stopped = 0;
  private wrote = false;
  private look_: ReturnType<typeof setTimeout> | undefined;
  private check: ReturnType<typeof setTimeout> | undefined;
  private proof: number[] = [];
  private held: Arrival[] = [];
  private blockEl: Element | null = null;
  private blockId = 0;
  private blockAt = 0;

  constructor(
    private readonly page: Page,
    private readonly on: Handlers,
    private readonly now: () => number = () => performance.now() / 1000,
  ) {}

  start(): () => void {
    this.safely(() => {
      const all = this.page.replies();
      const last = all[all.length - 1];
      this.know(all);
      if (last) this.meet(last, false);
    });
    this.observer = new MutationObserver((records) => this.safely(() => this.changed(records)));
    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      // The one attribute worth hearing about. Without the filter this is a flood.
      attributes: true,
      attributeFilter: ["data-is-streaming"],
    });
    const click = (e: Event): void =>
      this.safely(() => {
        const b = e.target instanceof Element ? e.target.closest("button, [role=button]") : null;
        if (b && isStop(b)) this.stopped = this.now();
      });
    // On claude, esc stops it too. That one sounds finished: knowing better would mean listening to what you type.
    const leave = (): void => this.finish("lost");
    document.addEventListener("click", click, true);
    window.addEventListener("pagehide", leave);
    return () => {
      this.observer?.disconnect();
      clearTimeout(this.look_);
      document.removeEventListener("click", click, true);
      window.removeEventListener("pagehide", leave);
      this.finish("lost");
      this.forget();
      this.reply = null;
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
      this.forget();
      this.reply = null;
      this.elsewhere = true;
    }
  }

  private changed(records: readonly MutationRecord[]): void {
    if (!this.note(records)) return;
    const now = this.now();
    // On a long page finding the newest reply is the dear part. Ration it.
    const rest = this.elsewhere && !(this.live && this.reply?.isConnected) ? this.scanCost / SHARE - (now - this.lastScan) : 0;
    const wait = Math.max(rest, Math.min(LONGEST, Math.max(GLANCE, this.lookCost / COUNTING)) - (now - this.lastLook));
    if (wait <= 0) this.look();
    else this.look_ ??= setTimeout(() => this.safely(() => this.look()), wait * 1000);
  }

  /** What changed, and whether any of it could matter. */
  private note(records: readonly MutationRecord[]): boolean {
    const { reply } = this;
    let worth = false;
    for (const r of records) {
      if (r.type === "attributes") {
        worth = this.elsewhere = true;
        continue;
      }
      const inside = reply !== null && reply.contains(r.target);
      if (!inside && (r.type === "characterData" || !(r.addedNodes.length + r.removedNodes.length))) continue;
      const el = r.target.nodeType === TEXT ? r.target.parentElement : (r.target as Element);
      const control = el?.closest?.(CONTROL);
      // One around the whole reply doesn't make the reply a button.
      if (!el || (control && !(inside && control !== reply && control.contains(reply)))) continue;
      worth = true;
      if (!inside) this.elsewhere = true;
      else if (r.type === "characterData") this.changedNodes.add(r.target);
      else for (const n of r.addedNodes) this.changedNodes.add(n);
    }
    return worth;
  }

  private look(): void {
    clearTimeout(this.look_);
    this.look_ = undefined;
    const at = this.now();
    this.lastLook = at;
    // Text we can see but haven't been told about would be counted and never played.
    this.note(this.observer?.takeRecords() ?? []);
    this.find(at);
    const { reply } = this;
    if (!reply) return;

    const length = lengthOf(reply);
    // One slow look is a hiccup. Slow every time is a long reply.
    this.lookCost += (Math.min(0.02, this.now() - at) - this.lookCost) * 0.3;
    if (length < this.length) {
      this.proof = [];
      this.held = [];
      this.shrunk ??= { at, from: this.length, opening: this.opening };
      // Whatever goes back into it is new.
      for (const n of this.changedNodes) if (n.nodeType === TEXT) this.told.set(n, Math.min(this.told.get(n) ?? 0, n.textContent?.length ?? 0));
      // Markers being swallowed, or a node on its way back. If it stays short, it is short.
      if (at - this.shrunk.at > 0.3 || length < this.length * 0.2) {
        this.length = length;
        this.opening = startOf(reply, START);
      }
    } else if (length > this.length) {
      const { shrunk } = this;
      // Emptied and filled again, a moment apart: what was there before isn't news.
      if (shrunk && at - shrunk.at < 1 && this.same(reply, shrunk.opening)) this.length = Math.max(this.length, Math.min(length, shrunk.from));
      this.shrunk = null;
      const grown = length - this.length;
      this.length = length;
      // Its beginning can change while it's written: thoughts fold away, a label is put right.
      this.opening = startOf(reply, START);
      if (grown > 0) this.grew(reply, this.fresh(reply, grown), at);
    }
    this.changedNodes.clear();
    this.settle();
  }

  /** Make sure we're watching the right one. */
  private find(at: number): void {
    const here = this.reply?.isConnected === true;
    if (here && !this.elsewhere) return;
    if (this.live && here && (at - this.lastGrowth < LULL || at - this.lastScan < 0.25)) return;
    const all = this.page.replies();
    if (!this.live) {
      // Seconds before the first word, usually. Long enough to get the band in.
      const busy = this.page.busy();
      if (busy && !this.busy) this.on.soon?.();
      this.busy = busy;
    }
    this.lastScan = this.now();
    this.scanCost = this.lastScan - at;
    const last = all[all.length - 1] ?? null;
    if (this.reply && !here) {
      const back = last !== null && !this.met.has(last) && lengthOf(last) >= this.length * 0.8 && (this.live ? this.same(last) : !this.anew(last) && again(last, { opening: this.opening, length: this.length }));
      if (back) {
        this.reply = last;
        this.changedNodes = new Set([last!]);
        this.goneAt = 0;
      } else if (this.live) {
        this.goneAt ||= at;
        if (at - this.goneAt < GRACE) return;
      }
    }
    this.elsewhere = false;
    if (last && last !== this.reply) this.meet(last, true);
    this.know(all);
  }

  private know(all: ArrayLike<Element>): void {
    for (let i = 0; i < all.length; i++) this.met.add(all[i]!);
  }

  private same(reply: Element, was = this.opening): boolean {
    const opening = was.slice(0, OPENING);
    return opening !== "" && startOf(reply, opening.length) === opening;
  }

  /** The page itself says this one's being written. One that had finished doesn't come back like that. */
  private anew(reply: Element): boolean {
    return reply.getAttribute("data-is-streaming") === "true";
  }

  private meet(reply: Element, arriving: boolean): void {
    // Something newer has begun, so this one is over, whatever its page says.
    if (this.reply && !this.reply.isConnected && this.opening) this.before = [...this.before.slice(1 - GONE_BY), { opening: this.opening, length: this.length, live: this.live }];
    this.finish(this.reply?.isConnected ? "done" : "lost");
    this.forget();
    this.reply = reply;
    this.opening = startOf(reply, START);
    const length = lengthOf(reply);
    const state = arriving ? this.page.state(reply) : "done";
    const first = !this.met.has(reply) && length < (state === "writing" && this.page.sure ? FRESH_SURE : FRESH);
    this.length = arriving && first && state !== "done" ? this.played(reply, length) : length;
    this.changedNodes = new Set([reply]);
    if (state !== "done") this.on.soon?.();
  }

  /** How much of this one has been heard already: some, if it was here a while ago and the page has brought it back. */
  private played(reply: Element, length: number): number {
    const anew = this.anew(reply);
    const was = this.before.findLast((a) => (a.live || !anew) && again(reply, a));
    if (!was) return 0;
    this.before = this.before.filter((a) => a !== was);
    return Math.min(length, was.length);
  }

  private forget(): void {
    this.proof = [];
    this.held = [];
    this.shrunk = null;
    this.opening = "";
    this.goneAt = 0;
    this.changedNodes.clear();
  }

  /** The last `n` characters that are new, in order, each with the element it sits in. */
  private fresh(reply: Element, n: number): { text: string; el: Element }[] {
    const out: { text: string; el: Element }[] = [];
    const walk = document.createTreeWalker(reply, 4 /* text */);
    let node: Node | null = reply;
    while (node.lastChild) node = node.lastChild;
    walk.currentNode = node;
    if (node.nodeType !== TEXT) node = walk.previousNode();
    for (; node && n > 0; node = walk.previousNode()) {
      if (!this.isNew(node, reply)) continue;
      const el = node.parentElement!;
      const outer = el.closest(CONTROL);
      if (outer && reply.contains(outer)) continue;
      const text = node.textContent ?? "";
      const take = Math.min(n, text.length - (this.told.get(node) ?? 0));
      this.told.set(node, text.length);
      if (take <= 0) continue;
      n -= take;
      out.push({ text: text.slice(text.length - take), el });
    }
    return out.reverse();
  }

  private isNew(node: Node, reply: Element): boolean {
    for (let n: Node | null = node; n; n = n.parentNode) {
      if (this.changedNodes.has(n)) return true;
      if (n === reply) return false;
    }
    return false;
  }

  private grew(reply: Element, pieces: readonly { text: string; el: Element }[], at: number): void {
    const arrivals: Arrival[] = [];
    /** Did a paragraph get longer? Whole ones turning up is a page being filled in. */
    let longer = false;
    for (const { text, el } of pieces) {
      const w = whereIs(el, reply);
      // The same one, or a longer copy put in its place.
      if (w.block === this.blockEl || (this.blockEl && !this.blockEl.isConnected && (w.block.textContent?.length ?? 0) > text.length)) longer ||= /[\p{L}\p{N}]/u.test(text);
      if (w.block !== this.blockEl) {
        const old = this.blockEl;
        if (old?.isConnected && this.live && at - this.blockAt < MOVING) {
          const where = old.compareDocumentPosition(w.block);
          if (where & BEFORE && !(where & AROUND)) continue;
        }
        // Same block, new element: the old one was thrown away mid-sentence.
        const back = this.live && old !== null && !old.isConnected && arrivals.length === 0 && (w.block.textContent?.length ?? 0) > text.length;
        if (!back) this.blockId++;
        this.blockEl = w.block;
      }
      this.blockAt = at;
      const last = arrivals[arrivals.length - 1];
      if (last && last.block === this.blockId) arrivals[arrivals.length - 1] = { ...last, text: last.text + text };
      else arrivals.push({ at, text, place: w.place, block: this.blockId, level: w.level, ordinal: w.ordinal });
    }
    if (arrivals.length === 0) return;
    if (this.stopped && at - this.stopped > 1) this.stopped = 0; // Whatever they stopped, it wasn't this.

    if (!this.live) {
      const state = this.page.state(reply);
      if (state === "done") return;
      this.wrote = state === "writing";
      if (!(this.page.sure && this.wrote)) {
        const recent = (x: number): boolean => at - x < PROOF_WINDOW;
        // Dots are what loaders are made of.
        if (longer || (this.wrote && arrivals.some((a) => /[\p{L}\p{N}]/u.test(a.text)))) this.proof.push(at);
        this.proof = this.proof.filter(recent);
        this.held = [...this.held.filter((a) => recent(a.at)), ...arrivals];
        if (this.proof.length < PROOF) return;
        arrivals.splice(0, arrivals.length, ...this.held.map((a) => ({ ...a, at })));
        this.held = [];
      }
      this.live = true;
      this.stopped = 0;
      this.on.begin(at);
    }
    this.lastGrowth = at;
    for (const a of arrivals) this.on.arrive(a);
  }

  /** Is it over? Asked after every look and on a timer in between. */
  private settle(): void {
    clearTimeout(this.check);
    if (!this.live || !this.reply) return;
    const at = this.now();
    if (!this.reply.isConnected || (this.elsewhere && at - this.lastGrowth > LULL)) {
      this.find(at);
      if (!this.live) return;
    }
    const quiet = at - this.lastGrowth;
    let need = SURE;
    let how: End["how"] = "done";
    if (!this.reply.isConnected) {
      need = quiet + GRACE - (at - this.goneAt);
      how = "lost";
    } else if (quiet >= SURE) {
      const state = this.page.state(this.reply);
      if (state === "writing") this.wrote = true;
      if (this.stopped && (state !== "writing" || quiet > 0.8)) {
        need = 0.3;
        how = "stopped";
      } else if (state === "writing") {
        need = GIVE_UP;
        how = "lost";
      } else if (state === "unknown") need = this.wrote ? GONE : PATIENCE;
    }
    // Something landed that hasn't been looked at yet. Nobody gets cut off on their last word.
    if (quiet >= need && this.look_) this.look();
    else if (quiet >= need) this.finish(how);
    else this.check = setTimeout(() => this.safely(() => this.settle()), Math.min(400, (need - quiet) * 1000 + 5));
  }

  private finish(how: End["how"]): void {
    clearTimeout(this.check);
    if (!this.live) return;
    this.live = false;
    this.stopped = 0;
    this.blockEl = null;
    this.proof = [];
    this.held = [];
    try {
      this.on.end(this.now(), how);
    } catch {
      /* the extension was reloaded under us; nothing left to tell */
    }
  }
}

interface Gone {
  readonly opening: string;
  readonly length: number;
}
/** Is this that one, put back? All of it has to be there, not only a first line they share. */
function again(reply: Element, was: Gone): boolean {
  const start = was.opening.slice(0, Math.max(1, Math.ceil(was.length * 0.8)));
  return start !== "" && lengthOf(reply) >= was.length * 0.8 && startOf(reply, start.length) === start;
}

/** The first of it, leaving out the buttons and what only a screen reader is told. */
function startOf(reply: Element, n: number): string {
  let out = "";
  const walk = document.createTreeWalker(reply, 4 /* text */);
  for (let node = walk.nextNode(); node && out.length < n; node = walk.nextNode()) {
    const outer = node.parentElement?.closest(CONTROL);
    if (!outer || !reply.contains(outer)) out += node.textContent ?? "";
  }
  return out.slice(0, n);
}

/** How much reply there is, leaving out the buttons. */
function lengthOf(reply: Element): number {
  let n = reply.textContent?.length ?? 0;
  for (const c of reply.querySelectorAll(CONTROL)) {
    const outer = c.parentElement?.closest(CONTROL);
    if (!outer || !reply.contains(outer)) n -= c.textContent?.length ?? 0;
  }
  return n;
}
