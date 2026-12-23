/**
 * The test files the branch check runs as a part of their own, each on a machine no other test shares (`reachParts`,
 * scripts/unit-repeats.ts; docs/testing.md, "Notes").
 *
 * connectorLauncher.test.ts bundles the command process, boots the whole core and runs for minutes. With no time on
 * record, the split weighed it as a typical 4 seconds and put it beside the longest integration files. While four of
 * them were at work at once, that part left 440 to 1,286 MiB free on a hosted runner of 16 GB in four traced runs, and
 * it lost the runner in three pull request runs. The launcher file was one of those four, not what fills the runner by
 * itself: once the others had ended, it and Vitest held 3 to 4 GB there.
 */
export const OWN_PART_FILES: readonly string[] = ["src/core/axi/connectorLauncher.test.ts"];

/** `split`'s parts of the other files, then one part for each selected file that takes its own. */
export function withOwnParts(
  files: readonly string[],
  split: (shared: readonly string[]) => string[][],
): string[][] {
  const own = files.filter((file) => OWN_PART_FILES.includes(file)).toSorted();
  const shared = files.filter((file) => !OWN_PART_FILES.includes(file));
  return [...(shared.length > 0 || own.length === 0 ? split(shared) : []), ...own.map((file) => [file])];
}

/** The line the check's summary carries for each selected file that takes its own part. */
export function ownPartLines(files: readonly string[]): string[] {
  return files
    .filter((file) => OWN_PART_FILES.includes(file))
    .map((file) => `\`${file}\` runs as a part of its own, whatever it holds (scripts/reach-own-part.ts).`);
}
