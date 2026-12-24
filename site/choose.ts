import type { Recording } from "../lab/replay";
import { DIRECTIONS, OLD } from "../src/directions";
import { noteLight, shown } from "../src/look/colour";
import { asked } from "./asked";
import { Show } from "./show";
import { stir } from "./stir";
import { surface } from "./surface";

/** For choosing by ear in two minutes. Same replies, every direction, switch at any moment. */
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const REPLIES: [string, string][] = [["question", "a short answer"], ["essay", "talking"], ["code", "code"], ["list", "a list"], ["thinking", "thinks, gets stuck, finishes"], ["which", "asks you something"]];
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven"];

async function main(): Promise<void> {
  const replies = new Map(((await (await fetch("replies.json")).json()) as Recording[]).map((r) => [r.id, r]));
  await Promise.all([document.fonts.load("800 40px rounded"), document.fonts.load("500 40px rounded")]).catch(() => {});
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const glass = surface($<HTMLCanvasElement>("glass"));
  glass.still = calm;
  const margin = (): [number, number, number] => (innerWidth < 760 ? [132, 20, 330] : [132, Math.max(40, innerWidth * 0.1), 270]);
  const show = new Show(glass, margin(), DIRECTIONS[0]!.id);
  addEventListener("resize", () => (show.writing.margin = margin()));
  stir(show);
  asked($("asked"), show);
  show.writing.tall = () => $("stage").clientHeight;
  show.onNote = (n) => {
    if (n.role !== "bass") document.documentElement.style.setProperty("--lit", `rgb(${noteLight(n.midi).map((c) => shown(c * 1.3)).join(" ")})`);
  };

  let reply = REPLIES[0]![0];
  let far = false;
  $("count").textContent = WORDS[DIRECTIONS.length] ?? String(DIRECTIONS.length);
  const mark = (): void => {
    for (const b of document.querySelectorAll<HTMLElement>("[data-sound]")) b.setAttribute("aria-checked", String(b.dataset.sound === show.sound));
    for (const b of document.querySelectorAll<HTMLElement>("[data-reply]")) b.setAttribute("aria-pressed", String(b.dataset.reply === reply && show.mood === "playing"));
  };
  show.onMood = mark;
  const play = async (id = reply): Promise<void> => {
    reply = id;
    await show.open();
    show.play(replies.get(id)!, far ? { near: 0 } : {});
    mark();
  };
  const use = async (sound: string): Promise<void> => {
    await show.open();
    await show.use(sound);
    if (show.mood !== "playing") await play();
    mark();
  };

  for (const [id, name] of REPLIES) {
    const b = document.createElement("button");
    b.className = "chip";
    b.type = "button";
    b.textContent = name;
    b.dataset.reply = id;
    b.onclick = () => void play(id);
    $("replies").append(b);
  }
  DIRECTIONS.forEach((d, i) => {
    const old = d.id === OLD;
    const b = document.createElement("button");
    b.className = "sound";
    b.type = "button";
    b.setAttribute("role", "radio");
    b.dataset.sound = d.id;
    b.innerHTML = "<div><kbd></kbd><b></b></div><span></span>";
    b.querySelector("kbd")!.textContent = String(old ? 0 : i + 1);
    b.querySelector("b")!.textContent = old ? "the old one" : d.name;
    b.querySelector("span")!.textContent = old ? "what it does today" : (d.about ?? "");
    b.onclick = () => void use(d.id);
    $("sounds").append(b);
  });
  $("far").onclick = () => {
    far = !far;
    $("far").setAttribute("aria-pressed", String(far));
    void play();
  };
  $("stop").onclick = () => show.stop();
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === " ") {
      if ((e.target as Element).closest("button")) return;
      e.preventDefault();
      if (show.mood === "playing") show.stop();
      else void play();
    }
    const d = e.key === "0" ? DIRECTIONS.find((x) => x.id === OLD) : DIRECTIONS.filter((x) => x.id !== OLD)[Number(e.key) - 1];
    if (d) void use(d.id);
  });
  mark();
  show.play(replies.get(reply)!);
  Object.assign(window, { show });
}

void main();
