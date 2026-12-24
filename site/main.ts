import type { Recording } from "../lab/replay";
import { CHOICES } from "../src/directions";
import { noteLight, shown } from "../src/look/colour";
import { asked, room } from "./asked";
import { link, opened, pasted, trim } from "./link";
import { pocket } from "./pocket";
import { Show } from "./show";
import { stir } from "./stir";
import { surface } from "../src/look/surface";

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

const CHIPS: [string, string][] = [["hello", "what is this?"], ["think", "think"], ["code", "write code"], ["list", "make a list"], ["ask", "ask me something"], ["poem", "a poem"]];

/** Someone sent you this. Read once and taken off the address, so nothing else on the page sees it. */
const sent = opened(location.hash);
if (sent) history.replaceState(null, "", location.pathname);

async function main(): Promise<void> {
  const replies = new Map(((await (await fetch("replies.json")).json()) as Recording[]).map((r) => [r.id, r]));
  // Letters are measured before they're drawn, so the letters have to be here.
  await Promise.all([document.fonts.load("800 40px rounded"), document.fonts.load("500 40px rounded")]).catch(() => {});

  const glass = surface($<HTMLCanvasElement>("glass"));
  glass.still = calm;
  const show = new Show(glass, () => room($("stage"), $("asked")), CHOICES[0]!.id);
  stir(show);
  show.writing.tall = () => $("stage").clientHeight;
  show.page = () => {
    glass.down = scrollY;
    glass.lit = 1 - 0.62 * Math.min(1, scrollY / (innerHeight * 0.8));
    return scrollY;
  };

  asked($("asked"), show);
  show.onNote = (n) => {
    if (n.role === "bass") return;
    document.documentElement.style.setProperty("--lit", `rgb(${noteLight(n.midi).map((c) => shown(c * 1.3)).join(" ")})`);
  };

  const words = $<HTMLInputElement>("words");
  let current = "";
  const mark = (): void => {
    for (const b of document.querySelectorAll<HTMLElement>("[data-say]")) b.setAttribute("aria-pressed", String(b.dataset.say === current && show.mood === "playing"));
  };

  const play = async (rec: Recording): Promise<void> => {
    current = rec.id;
    before = words.value = "";
    if (sounding) await sounding;
    show.play(rec);
    $("read").textContent = rec.pieces.map((p) => p.text).join("");
    mark();
  };
  const say = async (id: string): Promise<void> => {
    const rec = replies.get(id);
    if (!rec) return;
    offer(null);
    await play(rec);
  };

  /** Something of yours to send to someone. */
  const share = $<HTMLButtonElement>("share");
  let mine: Parameters<typeof link>[0] | null = null;
  const offer = (pieces: typeof mine): void => {
    mine = pieces && pieces.map((p) => p.text).join("").trim().length > 2 ? pieces : null;
    share.hidden = !mine;
    share.textContent = "copy a link that plays it";
  };
  share.addEventListener("click", () => {
    if (!mine) return;
    const url = `${location.origin}${location.pathname}${link(mine)}`;
    navigator.clipboard.writeText(url).then(
      () => (share.textContent = "copied. send it to someone"),
      () => {
        history.replaceState(null, "", url);
        share.textContent = "it's in the address bar now";
      },
    );
  });

  let before = "";
  let sounding: Promise<unknown> | null = null;
  let woke = -Infinity;
  /** Inside a click or a key. */
  const wake = (): Promise<unknown> => {
    if (sounding) return sounding;
    $("loud").textContent = "one moment";
    sounding = show.open().then(
      () => {
        $("loud").hidden = true;
        $("chips").hidden = $("mute").hidden = false;
        woke = performance.now();
      },
      () => {
        $("loud").textContent = "this browser won't let me make sound";
        $<HTMLButtonElement>("loud").disabled = true;
      },
    );
    return sounding;
  };

  for (const [id, name] of CHIPS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.textContent = name;
    b.dataset.say = id;
    $("chips").append(b);
  }
  $("loud").addEventListener("click", () => void wake().then(() => (sent ? play(sent) : say("hello"))));
  document.addEventListener("click", (e) => {
    const id = (e.target as Element).closest<HTMLElement>("[data-say]")?.dataset.say;
    // The second half of a double click lands on whatever has just turned up there.
    if (!id || performance.now() - woke < 400) return;
    void wake();
    under((e.target as Element).closest<HTMLElement>(".hear button"));
    if (current === id && show.mood === "playing") show.stop();
    else void say(id);
  });
  /** Down there the words are out of sight, so the light goes under what was pressed. */
  const under = (row: HTMLElement | null): void => {
    show.spot = row
      ? (k) => {
          const r = row.getBoundingClientRect();
          return [r.left + r.width * (0.02 + 0.96 * k), r.top + r.height / 2];
        }
      : null;
  };

  // Next to you for the first sentence, and then not.
  const far = $("far");
  let leaving = 0;
  const back = (): void => {
    clearTimeout(leaving);
    far.setAttribute("aria-pressed", "false");
    show.move(1);
  };
  far.addEventListener("click", () => {
    if (far.getAttribute("aria-pressed") === "true") return show.stop();
    under(far);
    void wake()
      .then(() => say("talk"))
      .then(() => {
        current = "";
        mark();
        far.setAttribute("aria-pressed", "true");
        leaving = window.setTimeout(() => show.move(0), 3200);
      });
  });
  show.onMood = (m) => {
    mark();
    if (m !== "playing") back();
  };

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    words.blur();
    show.stop();
  });
  words.addEventListener("keydown", (e) => {
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) void wake();
  });
  words.addEventListener("input", () => {
    show.spot = null;
    const now = words.value;
    let same = 0;
    while (same < before.length && same < now.length && before[same] === now[same]) same++;
    // Not half an emoji.
    if (same > 0 && /[\ud800-\udbff]/.test(now[same - 1]!)) same--;
    const gone = before.length - same;
    const come = now.slice(same);
    before = now;
    current = "";
    $("read").textContent = now;
    void wake().then(() => {
      if (gone > 0 && show.typing) show.untype(gone);
      if (come) show.type(come);
    });
  });
  const finish = (): void => {
    if (!show.typing) return;
    show.sent();
    offer(show.wrote);
  };
  words.addEventListener("blur", finish);
  $("say").addEventListener("submit", (e) => {
    e.preventDefault();
    finish();
    before = words.value = "";
  });
  // A block of text isn't typing. It arrives the way a reply would.
  words.addEventListener("paste", (e) => {
    const text = trim(e.clipboardData?.getData("text/plain") ?? "");
    if (text.length < 24) return;
    e.preventDefault();
    show.spot = null;
    const rec = pasted(text);
    void wake().then(() => play(rec)).then(() => offer(rec.pieces));
  });

  // Two buttons, one by the words and one where it's explained.
  const blinds = document.querySelectorAll<HTMLElement>("[data-blind]");
  let shut = false;
  for (const b of blinds)
    b.addEventListener("click", () => {
      shut = !shut;
      for (const x of blinds) {
        x.setAttribute("aria-pressed", String(shut));
        x.textContent = shut ? "give me the words back" : x === blinds[0] ? "hide the words" : "show me what it's told";
      }
      const away = scrollY > 200;
      if (away) scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
      const t0 = performance.now() + (away ? 500 : 0);
      const from = show.writing.shut;
      const step = (): void => {
        const k = Math.min(1, Math.max(0, (performance.now() - t0) / (calm ? 1 : 900)));
        show.writing.blind(from + ((shut ? 1 : 0) - from) * k * k * (3 - 2 * k));
        if (k < 1) requestAnimationFrame(step);
      };
      step();
    });

  show.wake = wake;
  // One switch, and it's the popup's. Whatever in there shuts it up shows up here, and this undoes it.
  const mute = $("mute");
  let audible = true;
  const turn = pocket($<HTMLIFrameElement>("pocket"), show, (yes) => {
    audible = yes;
    mute.setAttribute("aria-pressed", String(!yes));
    mute.textContent = yes ? "mute" : "muted";
  });
  mute.addEventListener("click", () => turn(!audible));

  // In silence first: a page can't make a sound until it's touched. It can show one.
  if (sent) {
    $("asked").hidden = false;
    $("asked").textContent = "somebody typed this for you.";
    show.writing.onLaid(($("stage").clientHeight - $("desk").offsetHeight) * 0.6, room($("stage"), $("asked"))[1]);
    $("loud").textContent = "hear it";
  } else show.play(replies.get("hello")!);
  Object.assign(window, { show });
}

void main();
