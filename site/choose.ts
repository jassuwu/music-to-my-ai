import type { Recording } from "../lab/replay";
import { DIRECTIONS, OLD } from "../src/directions";
import { noteLight, shown } from "../src/look/colour";
import { asked, room } from "./asked";
import { Show } from "./show";
import { stir } from "./stir";
import { surface } from "../src/look/surface";

/** For choosing by ear in two minutes. Same replies, every direction, switch at any moment. */
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const REPLIES: [string, string][] = [["question", "a short answer"], ["essay", "talking"], ["code", "code"], ["list", "a list"], ["thinking", "thinks, gets stuck, finishes"], ["which", "asks you something"]];
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven"];

async function main(): Promise<void> {
  const replies = new Map(((await (await fetch("long.json")).json()) as Recording[]).map((r) => [r.id, r]));
  await Promise.all([document.fonts.load("800 40px rounded"), document.fonts.load("500 40px rounded")]).catch(() => {});
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const glass = surface($<HTMLCanvasElement>("glass"));
  glass.still = calm;
  // Where you were, if you come back or press refresh: "#raga,essay".
  const [last, bit] = location.hash.slice(1).split(",");
  const show = new Show(glass, () => room($("stage"), $("asked")), (DIRECTIONS.find((d) => d.id === last) ?? DIRECTIONS[0]!).id);
  stir(show);
  asked($("asked"), show);
  show.writing.tall = () => $("stage").clientHeight;
  show.onNote = (n) => {
    if (n.role !== "bass") document.documentElement.style.setProperty("--lit", `rgb(${noteLight(n.midi).map((c) => shown(c * 1.3)).join(" ")})`);
  };

  let reply = (REPLIES.find(([id]) => id === bit) ?? REPLIES[0]!)[0];
  let far = false;
  $("count").textContent = WORDS[DIRECTIONS.length] ?? String(DIRECTIONS.length);
  const mark = (): void => {
    for (const b of document.querySelectorAll<HTMLElement>("[data-sound]")) b.setAttribute("aria-checked", String(show.loud && b.dataset.sound === show.sound));
    for (const b of document.querySelectorAll<HTMLElement>("[data-reply]")) b.setAttribute("aria-pressed", String(b.dataset.reply === reply && show.mood === "playing"));
  };
  let round = 0;
  show.onMood = (m) => {
    mark();
    // Until you've picked: the same one again, so all you have to do is change the sound.
    clearTimeout(round);
    if (m === "over" && show.loud) round = window.setTimeout(() => document.visibilityState === "visible" && show.mood === "over" && void play(), 600);
  };
  // Until someone presses something it's a silent film, and nothing says it's playing.
  const open = async (): Promise<void> => {
    $("loud").textContent = "one moment";
    await show.open().catch((e) => {
      $("loud").textContent = "this browser won't let me make sound";
      throw e;
    });
    $("loud").hidden = true;
  };
  const play = async (id = reply): Promise<void> => {
    reply = id;
    await open();
    // First, since it changes how much room is left for the words.
    keep();
    show.play(replies.get(id)!);
  };
  const keep = (): void => {
    history.replaceState(null, "", `#${show.sound},${reply}`);
    // Only where the repo is, which is where it can be done. And nobody's going back to the old one.
    $("pick").hidden = !/^(localhost|127\.)/.test(location.hostname);
    $("pick").style.visibility = show.sound === OLD ? "hidden" : "";
    $("pick").querySelector("code")!.textContent = `bun run pick ${show.sound}`;
    $("pick").querySelector("button")!.textContent = "copy";
    mark();
  };
  $("pick").querySelector("button")!.onclick = (e) => {
    const b = e.currentTarget as HTMLElement;
    navigator.clipboard.writeText($("pick").querySelector("code")!.textContent!).then(() => (b.textContent = "copied"), () => (b.textContent = "couldn't"));
  };
  const use = async (sound: string): Promise<void> => {
    const first = !show.loud;
    await open();
    await show.use(sound);
    if (first || show.mood !== "playing") await play();
    else keep();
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
    b.querySelector("span")!.textContent = old ? "version one, to compare with" : (d.about ?? "");
    b.onclick = () => void use(d.id);
    $("sounds").append(b);
  });
  $("far").onclick = () => {
    far = !far;
    $("far").setAttribute("aria-pressed", String(far));
    show.move(far ? 0 : 1);
    if (show.mood !== "playing" || !show.loud) void play();
  };
  $("loud").onclick = () => void play();
  $("stop").onclick = () => show.stop();
  $("top").onclick = () => void play();
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === " ") {
      if ((e.target as Element).closest("button")) return;
      e.preventDefault();
      if (show.mood === "playing") show.stop();
      else void play();
    }
    if (e.key === "r") void play();
    const d = e.key === "0" ? DIRECTIONS.find((x) => x.id === OLD) : DIRECTIONS.filter((x) => x.id !== OLD)[Number(e.key) - 1];
    if (d) void use(d.id);
  });
  mark();
  show.play(replies.get(reply)!);
  Object.assign(window, { show });
}

void main();
