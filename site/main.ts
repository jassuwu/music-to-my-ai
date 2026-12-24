import type { Recording } from "../lab/replay";
import { CHOICES } from "../src/directions";
import { noteLight, shown } from "../src/look/colour";
import { asked } from "./asked";
import { Show } from "./show";
import { stir } from "./stir";
import { surface } from "./surface";

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

const CHIPS: [string, string][] = [["hello", "what is this?"], ["thinking", "think"], ["code", "write code"], ["list", "make a list"], ["which", "ask me something"], ["poem", "a poem"]];

async function main(): Promise<void> {
  const replies = new Map(((await (await fetch("replies.json")).json()) as Recording[]).map((r) => [r.id, r]));
  // Letters are measured before they're drawn, so the letters have to be here.
  await Promise.all([document.fonts.load("800 40px rounded"), document.fonts.load("500 40px rounded")]).catch(() => {});

  const glass = surface($<HTMLCanvasElement>("glass"));
  glass.still = calm;
  const narrow = (): boolean => innerWidth < 640;
  const margin = (): [number, number, number] => (narrow() ? [132, 20, 210] : [138, Math.max(40, innerWidth * 0.1), 190]);
  const show = new Show(glass, margin(), CHOICES[0]!.id);
  addEventListener("resize", () => (show.writing.margin = margin()));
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
  show.onMood = mark;

  const say = async (id: string): Promise<void> => {
    const rec = replies.get(id);
    if (!rec) return;
    current = id;
    words.value = "";
    if (sounding) await sounding;
    show.play(rec);
    $("read").textContent = rec.pieces.map((p) => p.text).join("");
    mark();
  };

  let sounding: Promise<unknown> | null = null;
  /** Inside a click or a key. */
  const wake = (): Promise<unknown> => {
    if (sounding) return sounding;
    $("loud").textContent = "one moment";
    sounding = show.open().then(
      () => {
        $("loud").hidden = true;
        $("chips").hidden = false;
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
  $("loud").addEventListener("click", () => void wake().then(() => say("hello")));
  document.addEventListener("click", (e) => {
    const id = (e.target as Element).closest<HTMLElement>("[data-say]")?.dataset.say;
    if (!id) return;
    void wake();
    // Down here the words are out of sight, so the light goes under what was pressed.
    const row = (e.target as Element).closest<HTMLElement>(".hear button");
    show.spot = row
      ? (k) => {
          const r = row.getBoundingClientRect();
          return [r.left + r.width * (0.02 + 0.96 * k), r.top + r.height / 2];
        }
      : null;
    if (current === id && show.mood === "playing") show.stop();
    else void say(id);
  });

  let before = "";
  words.addEventListener("keydown", () => void wake());
  words.addEventListener("input", () => {
    show.spot = null;
    const now = words.value;
    let same = 0;
    while (same < before.length && same < now.length && before[same] === now[same]) same++;
    const gone = before.length - same;
    const come = now.slice(same);
    before = now;
    current = "";
    void wake().then(() => {
      if (gone > 0 && show.typing) show.untype(gone);
      if (come) show.type(come);
    });
  });
  words.addEventListener("blur", () => show.sent());
  $("say").addEventListener("submit", (e) => {
    e.preventDefault();
    show.sent();
    before = words.value = "";
  });

  const blind = $("blind");
  blind.addEventListener("click", () => {
    const to = blind.getAttribute("aria-pressed") === "true" ? 0 : 1;
    blind.setAttribute("aria-pressed", String(to === 1));
    blind.textContent = to ? "give me the words back" : "show me what it's told";
    scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
    const t0 = performance.now() + (scrollY > 200 ? 500 : 0);
    const step = (): void => {
      const k = Math.min(1, Math.max(0, (performance.now() - t0) / (calm ? 1 : 900)));
      const eased = k * k * (3 - 2 * k);
      show.writing.blind(to ? eased : 1 - eased);
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  });

  // In silence first: a page can't make a sound until it's touched. It can show one.
  show.play(replies.get("hello")!);
  Object.assign(window, { show });
}

void main();
