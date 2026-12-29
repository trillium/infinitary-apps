/**
 * The words `button` draws over more than one line, read from the lines the
 * page drew. The button's `scrollWidth` cannot tell: a word breaks once it is
 * wider than the room between the paddings, before anything overflows the
 * button (FORK-1520). Its key and the pending word it holds unseen are hidden
 * from reading, so they are left out. A word ends at a space, which holds for
 * the English labels these tests write.
 */
export function brokenWords(button: HTMLElement): string[] {
  const broken: string[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('[aria-hidden="true"]')) continue;
    for (const word of (node.textContent ?? "").matchAll(/\S+/g)) {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
      if (lines.size > 1) broken.push(word[0]);
    }
  }
  return broken;
}
