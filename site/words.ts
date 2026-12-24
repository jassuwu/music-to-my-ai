/** What a word is, in more than english. */

/** Written from the right. */
const BACK = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
/** Written without spaces, so a line can end anywhere. */
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** Never at the start of a line. */
export const CLOSING = /^[、。，．！？：；」』）】〉》”’ー…]$/u;

export const isBack = (s: string): boolean => BACK.test(s);
export const isDense = (s: string): boolean => DENSE.test(s);
/** Does it start from the right? The first letter says, whatever the punctuation before it. */
export const startsBack = (s: string): boolean => BACK.test(/\p{L}/u.exec(s)?.[0] ?? "");

const CODE_ENDS = /[;{}]\s*$|=>\s*$|^\s*[)\]}]|^\s*<\/?\w[^>]*>\s*$/;
const CODE_STARTS = /^\s*(?:import|export|const|let|var|def|class|function|func|fn|pub|public|private|static|return|if\s*\(|for\s*\(|while\s*\(|for \w+ in |elif|else:|try:|except|#include|#!|\/\/|\/\*|@\w+|SELECT |FROM |WHERE )/;

/** Code someone pasted as it was, with nothing round it to say so. */
export function looksLikeCode(text: string): boolean {
  const lines = text.split("\n").filter((l) => l.trim() !== "");
  if (lines.length < 2 || /^\s*(?:```|~~~)/m.test(text)) return false;
  return lines.filter((l) => CODE_ENDS.test(l) || CODE_STARTS.test(l)).length >= lines.length * 0.5;
}
