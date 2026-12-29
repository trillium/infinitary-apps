/**
 * A command's other search words, from its catalog message: one string of
 * words separated by commas, so a translation keeps them as one message.
 */
export function searchWords(words: string): readonly string[] {
  return words
    .split(/[,、，]/)
    .map((word) => word.trim())
    .filter(Boolean);
}
