import type { Tally } from "../stage/house";
import { noise, QUIET, type Noise } from "../stage/manners";
import { change, onSettings, settings } from "./settings";
import { isFor, isOurs, send, type Briefing, type Message } from "./wire";

/**
 * Asleep nearly always. Wakes to open the player, to mute, and to tell the
 * player when another tab starts making sound. Holds nothing in memory: Chrome
 * can end it between any two lines.
 */
let opening: Promise<boolean> | null = null;

/** True once there's a player to talk to. */
function wake(): Promise<boolean> {
  if (!chrome.offscreen) return Promise.resolve(false);
  opening ??= (async () => {
    if (!(await up())) {
      await chrome.offscreen.createDocument({
        url: "player.html",
        reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
        justification: "Plays a note for each piece of the reply as it arrives.",
      });
    }
    return true;
  })()
    // Two tabs asked at once and the other one won. That's a player too.
    .catch(() => up())
    .finally(() => {
      opening = null;
    });
  return opening;
}

const up = async (): Promise<boolean> =>
  (await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] })).length > 0;

/**
 * What it has to remember is in session storage: memory, gone when the browser
 * closes. One change at a time, or two tabs at once would each write over the other.
 */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(next: () => Promise<T>): Promise<T> {
  const it = turn.then(next, next);
  turn = it;
  return it;
}

/** Is some other tab making sound someone can hear? Needs no permission. */
async function audible(): Promise<boolean> {
  const tabs = await chrome.tabs.query({ audible: true });
  return tabs.some((t) => !t.mutedInfo?.muted);
}

/**
 * Asked every time a tab starts or stops, player or no player: a call that's
 * been going for ten minutes is a call, even if nobody was here to notice.
 */
const others = (): Promise<Noise> =>
  inTurn(async () => {
    const { others: was = QUIET } = (await chrome.storage.session.get("others")) as { others?: Noise };
    const is = noise(was, await audible(), Date.now() / 1000);
    if (is !== was) await chrome.storage.session.set({ others: is });
    return is;
  });

/**
 * Tabs that were open before this was installed, updated or switched on. There's
 * nothing of ours in them until they load again. The popup reads this, to say so.
 */
const before = (loaded?: number): Promise<void> =>
  inTurn(async () => {
    const { before: were } = (await chrome.storage.session.get("before")) as { before?: number[] };
    if (!were) await chrome.storage.session.set({ before: (await chrome.tabs.query({})).map((t) => t.id).filter((id) => id !== loaded) });
    else if (loaded !== undefined && were.includes(loaded)) await chrome.storage.session.set({ before: were.filter((id) => id !== loaded) });
  });
void before();

async function answer(m: Extract<Message, { to: "background" }>): Promise<unknown> {
  if (m.t === "wake") return (await settings()).on ? wake() : false;
  if (m.t === "remember") {
    await chrome.storage.session.set({ tally: m.tally });
    return true;
  }
  const { tally = null } = (await chrome.storage.session.get("tally")) as { tally?: Tally };
  return { settings: await settings(), tally, others: await others() } satisfies Briefing;
}

chrome.runtime.onMessage.addListener((m: unknown, from, reply) => {
  if (!isFor("background", m)) return false;
  // A chat page may ask for a player. The rest is none of its business.
  if (m.t !== "wake" && !isOurs(from)) return false;
  answer(m).then(reply, () => reply(undefined));
  return true;
});

async function told(): Promise<void> {
  const { on } = await others();
  if (await up()) await send({ to: "player", t: "outside", audible: on });
}
chrome.tabs.onUpdated.addListener((id, what) => {
  if (what.status === "loading") void before(id);
  if (what.audible !== undefined || what.mutedInfo !== undefined) void told();
});
chrome.tabs.onRemoved.addListener(() => void told());

onSettings((s) => {
  void badge(s.on);
  void send({ to: "player", t: "settings", settings: s });
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-mute") void settings().then((s) => change({ on: !s.on }));
});

const badge = async (on: boolean): Promise<void> => {
  await chrome.action.setBadgeBackgroundColor({ color: "#6b6b76" });
  await chrome.action.setBadgeText({ text: on ? "" : "off" });
};
chrome.runtime.onStartup.addListener(() => void settings().then((s) => badge(s.on)));
chrome.runtime.onInstalled.addListener(() => void settings().then((s) => badge(s.on)));
