/**
 * The fork's phone scope: the approved plan for FORK-1523, part words-skip-phones, says a change whose phone files are
 * all generated starts no phone checks. The generated phone files are proved current by `pnpm check`, so they select no
 * iPhone part and no Android journey part. The choosers read the hand-written files alone, so a change that also edits
 * hand-written phone code is chosen by those files. A generator's own script (scripts/generate-phone-*.ts) is not
 * generated output and still counts. Used by scripts/affected-phone.ts and scripts/affected-android.ts, one hook each.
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
