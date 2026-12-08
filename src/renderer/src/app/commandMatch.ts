/**
 * How command search matches a typed word, once words are typed.
 *
 * A word matches when it sits inside a label or another word, ignoring case,
 * or when it matches the starts of that text's words, the way VS Code's
 * command palette filters (`matchesWords`). A word of 5 letters or more that
 * misses both still matches one insert, delete, substitution, or adjacent
 * swap from a single word, never from the joined text, and that near miss
 * ranks below a real word match. VS Code's palette puts misses in a similar
 * bucket through TF-IDF; this one-letter rule stands in for that bucket, and
 * it is what makes a one-letter miss of a section name find it.
 * Spaced single letters match letters in order inside one text, the label or
 * one other word, never across those texts joined, and that match ranks below
 * the word tiers. An unspaced fragment such as intl matches only a section
 * row, the same way, when no word matched.
 */

export type MatchTier = 1 | 2 | 3 | 4;

const WORD = /[\p{L}\p{N}]+/gu;

export function queryWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** 1: every word sits in the label. 2: in the label or other words. 3: one wrong letter. 4: letters in order. */
export function matchTier(
  query: string,
  label: string,
  otherWords: readonly string[] = [],
): MatchTier | null {
  const words = queryWords(query);
  if (words.length === 0) return 1;
  // Spaced single letters are a letter sequence, not a word sitting in the label.
  if (words.every((word) => word.length === 1)) {
    return lettersInOrder(query, label, otherWords) ? 4 : null;
  }
  let tier: MatchTier = 1;
  for (const word of words) {
    const hit = wordTier(word, label, otherWords);
    if (hit === null) return null;
    if (hit > tier) tier = hit;
  }
  return tier;
}

/** A section label still matches letters in order when no word matched. */
export function letterSequenceTier(
  query: string,
  label: string,
  otherWords: readonly string[] = [],
): 4 | null {
  return lettersInOrder(query, label, otherWords) ? 4 : null;
}

/** Spaces ignored. Each typed letter appears later in one text, never across texts joined. */
function lettersInOrder(query: string, label: string, otherWords: readonly string[]): boolean {
  const needles = query.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (needles.length === 0) return false;
  return [label, ...otherWords].some((text) => sequenceIn(needles, text));
}

function sequenceIn(needles: string, text: string): boolean {
  let at = 0;
  for (const char of text.toLowerCase()) {
    if (char === needles[at]) at += 1;
    if (at === needles.length) return true;
  }
  return false;
}

function wordTier(word: string, label: string, otherWords: readonly string[]): MatchTier | null {
  if (sitsIn(label, word)) return 1;
  if (otherWords.some((text) => sitsIn(text, word))) return 2;
  if (word.length < 5) return null;
  const targets = [...splitWords(label), ...otherWords.flatMap(splitWords)];
  // A shorter word would let a panel title such as Tasks match Task.
  return targets.some((target) => target.length >= 5 && oneEdit(word, target)) ? 3 : null;
}

function sitsIn(text: string, word: string): boolean {
  return text.toLowerCase().includes(word) || wordBoundary(text, word);
}

function splitWords(text: string): string[] {
  return text.toLowerCase().match(WORD) ?? [];
}

function isWordStart(text: string, index: number): boolean {
  if (index === 0) return true;
  const previous = text[index - 1] ?? "";
  const current = text[index] ?? "";
  if (/[\s\p{P}\p{S}]/u.test(previous)) return true;
  return /[\p{Ll}\p{N}]/u.test(previous) && /[\p{Lu}]/u.test(current);
}

/** The first letter starts a word. Each later letter continues, or starts a later word. */
function wordBoundary(text: string, word: string): boolean {
  const query = word.toLowerCase();
  const lower = text.toLowerCase();
  if (query.length === 0 || query.length > lower.length) return false;
  for (let start = 0; start < lower.length; start++) {
    if (!isWordStart(text, start) || lower[start] !== query[0]) continue;
    if (walk(query, lower, text, 1, start + 1)) return true;
  }
  return false;
}

function walk(
  query: string,
  lower: string,
  text: string,
  queryAt: number,
  textAt: number,
): boolean {
  if (queryAt === query.length) return true;
  if (
    textAt < lower.length &&
    lower[textAt] === query[queryAt] &&
    walk(query, lower, text, queryAt + 1, textAt + 1)
  ) {
    return true;
  }
  for (let next = textAt; next < lower.length; next++) {
    if (!isWordStart(text, next) || lower[next] !== query[queryAt]) continue;
    if (walk(query, lower, text, queryAt + 1, next + 1)) return true;
  }
  return false;
}

function oneEdit(query: string, word: string): boolean {
  const left = query.toLowerCase();
  const right = word.toLowerCase();
  if (left === right) return false;
  const gap = left.length - right.length;
  if (Math.abs(gap) > 1) return false;
  if (gap === 0) {
    const diffs: number[] = [];
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) diffs.push(i);
    if (diffs.length === 1) return true;
    const at = diffs[0];
    return (
      diffs.length === 2 &&
      at !== undefined &&
      diffs[1] === at + 1 &&
      left[at] === right[at + 1] &&
      left[at + 1] === right[at]
    );
  }
  const [longer, shorter] = gap > 0 ? [left, right] : [right, left];
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < longer.length && j < shorter.length) {
    if (longer[i] === shorter[j]) {
      i++;
      j++;
    } else if (skipped) return false;
    else {
      skipped = true;
      i++;
    }
  }
  return true;
}
