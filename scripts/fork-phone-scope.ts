/**
 * The fork's phone scope: the approved plan for FORK-1523, part words-skip-phones, says changes that only add words
 * stop starting phone checks, and the captain chose on review that card code still starts the iPhone check. So a generated
 * words file whose change edits only its words selects no iPhone part (`withoutWordOnlyPhoneFiles`, judged by the chooser's
 * own reader). Every generated file is left out of the Android chooser (`withoutGeneratedPhoneFiles`). A generator's own
 * script (scripts/generate-phone-*.ts) is not generated output and still counts.
 */

const GENERATED_PHONE_FILES: readonly RegExp[] = [
  // Android's string resources, one folder per language.
  /^android\/.*\/res\/values[^/]*\/strings[^/]*\.xml$/,
  // Android's generated Kotlin, JSON and text resources, and the generated scripts in its assets.
  /^android\/.*\.generated\.(js|kt|json|tsv)$/,
  // iOS's localized string tables, one folder per language.
  /^ios\/.*\.lproj\/[^/]+$/,
  // iOS's generated Swift, JSON and script files.
  /^ios\/.*\.generated\.(swift|json|js)$/,
];

const isGeneratedPhoneFile = (path: string) => GENERATED_PHONE_FILES.some((pattern) => pattern.test(path));

/** The changed paths the Android chooser reads: every path but the generated phone files; an unreadable change stays unreadable. */
export function withoutGeneratedPhoneFiles(paths: readonly string[] | undefined): string[] | undefined {
  return paths?.filter((path) => !isGeneratedPhoneFile(path));
}

// A generated words catalog's JSON entry, one per line: `{"said":{...},"words":"..."}`, with its comma.
const WORDS_ENTRY = /^\s*\{"said":.*,"words":".*"\},?$/;

/** Whether a zero-context diff of a generated JSON file changes only words entries, and at least one line. */
export function wordsEntriesOnly(diff: string): boolean {
  const changed = diff.split("\n").filter((line) => /^[+-]/.test(line) && !/^(\+\+\+|---) /.test(line));
  return changed.length > 0 && changed.every((line) => WORDS_ENTRY.test(line.slice(1)));
}

/** An iOS string table, in the app or the kit: every line is a word, so its change is words alone by its path. */
export const isWordsTablePath = (path: string) => /^ios\/.*\.lproj\/[^/]+$/.test(path);

/**
 * The changed paths the iPhone chooser reads: every path but a generated phone file that `wordsOnly` judges a change to
 * its words alone. A generated file whose change also edits code, or that `wordsOnly` cannot place, stays in the change.
 */
export function withoutWordOnlyPhoneFiles(paths: readonly string[], wordsOnly: (path: string) => boolean): string[] {
  return paths.filter((path) => !(isGeneratedPhoneFile(path) && wordsOnly(path)));
}
