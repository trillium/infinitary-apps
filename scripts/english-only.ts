/**
 * The fork's English-only words (docs/i18n.md, "Translating"): a message or a
 * docs site page or section that only this fork has needs no language but
 * English. The app already shows a message's English where a language lacks
 * it, and the docs site a page's English, so only the checks change: the
 * message check (scripts/generate-messages.ts) and the docs site's languages
 * check (scripts/docs-site-languages.ts) let a language leave out what these
 * lists name, and hold everything else as before.
 *
 * Each list is one entry a line, in name order, with `#` lines as comments:
 * `messages.txt` names message ids, and `docs-site.txt` names an English
 * page by its path in the docs folder (`settings.md`) or one of its sections
 * by the heading's id (`settings.md#web-view`), which takes the section's
 * deeper headings with it. The fork's upstream merge rewrites both from what
 * the fork's English has and upstream's lacks (scripts/refresh-english-only.ts),
 * so an entry upstream gains drops off and upstream's own translations come
 * with it; between merges, the change that adds a word only the fork has adds
 * its entry.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const ENGLISH_ONLY_MESSAGES = ".capabilities/english-only/messages.txt";
export const ENGLISH_ONLY_DOCS = ".capabilities/english-only/docs-site.txt";

/** A list's entries, and what is wrong with its file. */
export type EnglishOnlyList = { entries: ReadonlySet<string>; problems: string[] };

/** Names in order: by UTF-16 code unit, the same on every computer, as the catalogs keep theirs. */
const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A list's entries from its text: the lines that are neither blank nor a `#` comment. */
export function parseEnglishOnly(path: string, text: string): EnglishOnlyList {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
  const entries = new Set(lines);
  // Two changes that each add an entry write different lines only while every line sorts to its own place.
  const sorted = lines.every((line, at) => at === 0 || byName(lines[at - 1] as string, line) < 0);
  return {
    entries,
    problems: sorted ? [] : [`${path}: keep one entry a line, each once and in name order`],
  };
}

/** A list as the project keeps it, empty when the file is missing. */
export function readEnglishOnly(path: string, root = "."): EnglishOnlyList {
  const full = join(root, path);
  return parseEnglishOnly(path, existsSync(full) ? readFileSync(full, "utf8") : "");
}

/** A list's file: its comment, then its entries in name order. */
export function englishOnlyText(comment: readonly string[], entries: Iterable<string>): string {
  return `${[...comment.map((line) => `# ${line}`), ...[...new Set(entries)].sort(byName)].join("\n")}\n`;
}
