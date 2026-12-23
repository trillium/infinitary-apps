/**
 * The fork's phone scope (FORK-1523's part words-skip-phones, the captain's "a change whose phone files are all generated
 * starts no phone checks"): the generated phone files that `pnpm check` already proves current are not a reason to run the
 * iPhone or Android journeys. The chooser reads the hand-written files alone, so a change that also edits hand-written phone
 * code is chosen by those files, and a generator's own script (scripts/generate-phone-*.ts) is never generated, so it counts.
 * Used by scripts/affected-phone.ts and scripts/affected-android.ts through one hook each.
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

export function isGeneratedPhoneFile(path: string): boolean {
  return GENERATED_PHONE_FILES.some((pattern) => pattern.test(path));
}

/** The changed paths the phone and Android choosers read: every path but the generated phone files; an unreadable change stays unreadable. */
export function withoutGeneratedPhoneFiles(paths: readonly string[]): string[];
export function withoutGeneratedPhoneFiles(paths: undefined): undefined;
export function withoutGeneratedPhoneFiles(paths: readonly string[] | undefined): string[] | undefined;
export function withoutGeneratedPhoneFiles(paths: readonly string[] | undefined): string[] | undefined {
  return paths?.filter((path) => !isGeneratedPhoneFile(path));
}
