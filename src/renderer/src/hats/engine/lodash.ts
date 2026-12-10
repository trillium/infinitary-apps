/**
 * The lodash-es functions Cursorless's allocator uses, written out so the
 * window takes no new package for them. `deburr` follows lodash's own ranges:
 * it folds only the Latin-1 Supplement and Latin Extended-A letters and strips
 * only combining marks, so a letter outside them, such as Vietnamese ạ or ơ,
 * stays as it is, and Cursorless leaves it bare as it does in VS Code.
 */
// i18n-exempt: letter folding for hat keys, never shown
const FOLDS: readonly [string, string][] = [
  ["ÀÁÂÃÄÅĀĂĄ", "A"], ["àáâãäåāăą", "a"], ["ÇĆĈĊČ", "C"], ["çćĉċč", "c"],
  ["ÐĎĐ", "D"], ["ðďđ", "d"], ["ÈÉÊËĒĔĖĘĚ", "E"], ["èéêëēĕėęě", "e"], ["ĜĞĠĢ", "G"],
  ["ĝğġģ", "g"], ["ĤĦ", "H"], ["ĥħ", "h"], ["ÌÍÎÏĨĪĬĮİ", "I"], ["ìíîïĩīĭįı", "i"],
  ["Ĵ", "J"], ["ĵ", "j"], ["Ķ", "K"], ["ķĸ", "k"], ["ĹĻĽĿŁ", "L"], ["ĺļľŀł", "l"],
  ["ÑŃŅŇŊ", "N"], ["ñńņňŋ", "n"], ["ÒÓÔÕÖØŌŎŐ", "O"], ["òóôõöøōŏő", "o"], ["ŔŖŘ", "R"],
  ["ŕŗř", "r"], ["ŚŜŞŠ", "S"], ["śŝşš", "s"], ["ŢŤŦ", "T"], ["ţťŧ", "t"],
  ["ÙÚÛÜŨŪŬŮŰŲ", "U"], ["ùúûüũūŭůűų", "u"], ["Ŵ", "W"], ["ŵ", "w"], ["ÝŶŸ", "Y"],
  ["ýÿŷ", "y"], ["ŹŻŽ", "Z"], ["źżž", "z"], ["Æ", "Ae"], ["æ", "ae"], ["Þ", "Th"],
  ["þ", "th"], ["ß", "ss"], ["Ĳ", "IJ"], ["ĳ", "ij"], ["Œ", "Oe"], ["œ", "oe"],
  ["ŉ", "'n"], ["ſ", "s"],
];
const FOLDED = new Map(FOLDS.flatMap(([chars, folded]) => [...chars].map((char) => [char, folded] as const)));

export function deburr(text: string): string {
  return text
    .replace(/[\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff\u0100-\u017f]/g, (char) => FOLDED.get(char) ?? char)
    .replace(/[\u0300-\u036f\ufe20-\ufe2f\u20d0-\u20ff]/g, "");
}

export function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
}

export function memoize<Arg, Result>(compute: (arg: Arg) => Result): (arg: Arg) => Result {
  const known = new Map<Arg, Result>();
  return (arg) => {
    if (!known.has(arg)) known.set(arg, compute(arg));
    return known.get(arg) as Result;
  };
}

export function min(values: readonly number[]): number | undefined {
  return values.length === 0 ? undefined : Math.min(...values);
}

export function range(start: number, end: number): number[] {
  return Array.from({ length: Math.max(0, end - start) }, (_, at) => start + at);
}

export function uniq<Item>(items: readonly Item[]): Item[] {
  return [...new Set(items)];
}
