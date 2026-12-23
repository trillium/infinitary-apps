/**
 * The test files the branch check runs as a part of their own, each on a machine no other test shares (`reachParts`,
 * scripts/unit-repeats.ts; docs/testing.md, "Notes").
 *
 * connectorLauncher.test.ts bundles the command process, boots the whole core and runs for minutes. With no time on
 * record, the split weighed it as a typical 4 seconds and put it beside the heaviest integration files, on the part
 * that lost a hosted runner of 16 GB in three pull request runs and in one of two measured rounds. By itself the file
 * leaves 8.2 GB free there. The part it left runs as short of memory without it, which the limit in
 * scripts/reach.vitest.config.ts answers.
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
