/**
 * A section name cut to the room the card mini-map has for it, with an
 * ellipsis (docs/renderer.md, "The card mini-map"). The words are cut here and
 * not by a CSS ellipsis, which leaves a button's words wider than its box:
 * the language sweep reads that as words that do not fit their control.
 * `width` is the drawn width of a run of words in the name's own font.
 */
export function fitName(name: string, room: number, width: (text: string) => number): string {
  if (width(name) <= room) return name;
  // By code point, so a cut never splits a character in two.
  const letters = Array.from(name);
  const cut = (count: number) => `${letters.slice(0, count).join("").trimEnd()}…`;
  let low = 0;
  let high = letters.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (width(cut(mid)) <= room) low = mid;
    else high = mid - 1;
  }
  return cut(low);
}
