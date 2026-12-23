/**
 * The test files the branch check runs as a part of their own, each on a machine no other test shares (`reachParts`,
 * scripts/unit-repeats.ts; docs/testing.md, "Notes").
 *
 * connectorLauncher.test.ts bundles the command process, boots the whole core and sends the launcher lines of up to
 * 24 MB. One of its tests alone peaked at 6.5 to 8.6 GiB on a Mac, Vitest and the programs it starts included, where
 * an integration worker's share is 2 GiB (`TEST_PROCESS_MEMORY_BYTES`, scripts/job-cores.ts). A split by time cannot
 * see that: with no time on record the file weighed a typical 4 seconds, so it landed beside the longest integration
 * files. That part left as little as 440 MiB free on a hosted runner of 16 GB and lost the runner in three pull
 * request runs.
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
