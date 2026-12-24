import type { Show } from "./show";

/** The question, in a bubble on top of the reply it got. */
export function asked(el: HTMLElement, show: Show): void {
  show.onAsked = (what) => {
    el.textContent = what;
    el.hidden = what === "";
  };
  show.writing.onLaid = (top, left) => (el.style.transform = `translate(${left - 4}px, ${top - 14}px) translateY(-100%)`);
  show.writing.onUp = (by) => {
    el.style.translate = `0 ${-by}px`;
    el.style.opacity = String(Math.max(0, 1 - by / 40));
  };
}

/** What the title, the question and the buttons leave over. They wrap as they please, so it's measured. */
export function room(stage: HTMLElement, bubble: HTMLElement): readonly [number, number, number] {
  const under = stage.querySelector(".top")!.getBoundingClientRect().height;
  const over = stage.querySelector(".desk")!.getBoundingClientRect().height;
  const asks = bubble.offsetHeight;
  return [under + (asks ? asks + 20 : 16), innerWidth < 760 ? 20 : Math.max(40, innerWidth * 0.1), over + 34];
}
