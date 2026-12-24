import { change, onSettings, settings } from "./settings";
import type { Tally } from "../stage/house";
import { noise, QUIET, type Noise } from "../stage/manners";
import { isFor, isOurs, send, type Briefing, type Kept, type Message } from "./wire";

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

/** Is some other tab making sound someone can hear? Needs no permission. */
async function audible(): Promise<boolean> {
  const tabs = await chrome.tabs.query({ audible: true });
  return tabs.some((t) => !t.mutedInfo?.muted);
}

/**
 * Asked every time a tab starts or stops, player or no player: a call that's
 * been going for ten minutes is a call, even if nobody was here to notice.
 */
let listening: Promise<Noise> = Promise.resolve(QUIET);
function others(): Promise<Noise> {
  const next = async (): Promise<Noise> => {
    const { others: was = QUIET } = (await chrome.storage.session.get("others")) as { others?: Noise };
    const is = noise(was, await audible(), Date.now() / 1000);
    if (is !== was) await chrome.storage.session.set({ others: is });
    return is;
  };
  // One at a time, or two tabs at once would each write over the other.
  return (listening = listening.then(next, next));
}

async function answer(m: Extract<Message, { to: "background" }>): Promise<unknown> {
  if (m.t === "wake") return (await settings()).on ? wake() : false;
  if (m.t === "remember") {
    // In memory only: Chrome never writes this to disk, and forgets it on quitting.
    await chrome.storage.session.set({ tally: m.tally, kept: m.kept });
    return true;
  }
  const { tally = null, kept = null } = (await chrome.storage.session.get(["tally", "kept"])) as { tally?: Tally; kept?: Kept };
  if (m.t === "last") return kept;
  return { settings: await settings(), tally, kept, others: await others() } satisfies Briefing;
}

chrome.runtime.onMessage.addListener((m: unknown, from, reply) => {
  if (!isFor("background", m)) return false;
  // A chat page may ask for a player. What other tabs said is none of its business.
  if (m.t !== "wake" && !isOurs(from)) return false;
  answer(m).then(reply, () => reply(undefined));
  return true;
});

async function told(): Promise<void> {
  const { on } = await others();
  if (await up()) await send({ to: "player", t: "outside", audible: on });
}
chrome.tabs.onUpdated.addListener((_, what) => {
  if (what.audible !== undefined || what.mutedInfo !== undefined) void told();
});
chrome.tabs.onRemoved.addListener(() => void told());

onSettings((s) => {
  void badge(s.on);
  void send({ to: "player", t: "settings", settings: s });
  // Told to stay out of a site: that goes for what it remembers of it too.
  void chrome.storage.session.get("kept").then(({ kept }) => {
    if (kept && s.skip.includes((kept as Kept).from)) return chrome.storage.session.set({ kept: null });
  });
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle") void settings().then((s) => change({ on: !s.on }));
});

const badge = async (on: boolean): Promise<void> => {
  await chrome.action.setBadgeBackgroundColor({ color: "#6b6b76" });
  await chrome.action.setBadgeText({ text: on ? "" : "off" });
};
chrome.runtime.onStartup.addListener(() => void settings().then((s) => badge(s.on)));
chrome.runtime.onInstalled.addListener(() => void settings().then((s) => badge(s.on)));
