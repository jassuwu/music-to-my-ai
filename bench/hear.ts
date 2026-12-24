/**
 * The built extension, end to end: a pretend chat page writes a reply, and this
 * counts the notes that come out of the hidden page and how far behind they are.
 *
 *   bun bench/hear.ts [tab 1 or 2] [reply]
 */
import { browser } from "./drive";
import { answers } from "./serve";

const [tab = "1", reply = "refactor"] = process.argv.slice(2);
const chrome = await browser(["--autoplay-policy=no-user-gesture-required"]);
const page = await chrome.open("http://localhost/", [1400, 900], await answers());
const until = async (js: string, seconds: number): Promise<void> => {
  for (let i = 0; i < seconds * 10 && !(await page.evaluate<boolean>(js)); i++) await Bun.sleep(100);
};
await until("!!window.bench && document.querySelector('#log').textContent.includes('ready')", 20);
await page.evaluate(`bench.play(${Number(tab)}, ${JSON.stringify(reply)}).then(() => (window.written = true)), 0`);
await until("window.written === true", 60);
await Bun.sleep(5000);
const { notes, loudest, trouble } = await page.evaluate<{ notes: { at: number; cause: number }[]; loudest: number; trouble: string }>("({ notes: heard.notes, loudest: heard.loudest, trouble: heard.trouble })");
const late = notes.map((n) => n.at - n.cause).sort((a, b) => a - b);
console.log(`tab ${tab}, ${reply}: ${notes.length} notes, half of them inside ${late[late.length >> 1]?.toFixed(0)} ms of the text reaching the player, loudest ${loudest.toFixed(3)}${trouble ? `, trouble: ${trouble}` : ""}`);
await page.shot(`.out/bench-${tab}.png`);
await chrome.close();
process.exit(notes.length > 0 && loudest > 0 && !trouble ? 0 : 1);
