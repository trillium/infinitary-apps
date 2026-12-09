/**
 * The few lodash-es functions Cursorless's allocator uses, written out so the
 * window takes no new package for them. `deburr` strips accents with Unicode
 * decomposition, then maps the Latin letters that do not decompose the way
 * lodash does.
 */
// i18n-exempt: letter folding for hat keys, never shown
const NOT_DECOMPOSED: Record<string, string> = {
  "Æ": "Ae", "Ð": "D", "Ø": "O", "Þ": "Th", "ß": "ss", "æ": "ae", "ð": "d", "ø": "o",
  "þ": "th", "Đ": "D", "đ": "d", "Ħ": "H", "ħ": "h", "ı": "i", "Ĳ": "IJ", "ĳ": "ij",
  "ĸ": "k", "Ŀ": "L", "ŀ": "l", "Ł": "L", "ł": "l", "ŉ": "'n", "Ŋ": "N", "ŋ": "n",
  "Œ": "Oe", "œ": "oe", "Ŧ": "T", "ŧ": "t", "ſ": "s",
};

export function deburr(text: string): string {
  return text
    .replace(/[À-ſ]/g, (char) => NOT_DECOMPOSED[char] ?? char)
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

export function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
}

export function isEqual(left: Set<string>, right: Set<string>): boolean {
  return left.size === right.size && [...left].every((item) => right.has(item));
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
