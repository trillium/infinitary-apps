import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HOSTED_PARTS, LINUX_PLACES, laneOf, linuxParts } from "./journey-budget.ts";
import { journeyComparison, journeyRounds } from "./journey-runs.ts";

/**
 * Gives a large change's journeys more jobs on GitHub's machines than
 * journey-budget.ts placed them in, and leaves an ordinary change's placement
 * alone (docs/testing/fork_journey-parts.md). The choose-journeys action runs
 * it after that script:
 *
 *   node scripts/fork_journey-parts.ts --base <ref> --placement <placement.json> [--hosted]
 *
 * The fork merges each upstream release as one change, and its runs find no
 * batch's journey times, so the jobs follow the files a change names and
 * edits. Pull request 569's run (53231234958: 574 files, 62 of them edited)
 * had one Mac job and five Linux ones, and its Mac job ran out of its 90
 * minutes.
 */

/**
 * In that run a file took a part about half a minute each time it ran, beside
 * about five minutes of setup, so 40 keep a part near 25 minutes.
 */
const FILE_RUNS_PER_LINUX_PART = 40;

/**
 * An edited file runs every test on the Mac once more, which took that run
 * over a minute a file; the other files run only their few tests that need a
 * Mac, 22 minutes for all 574. So only edited files add Mac parts.
 */
const EDITED_FILES_PER_MAC_PART = 20;

/** GitHub runs at most five Mac jobs at once for a repository of a personal account, so a sixth part would only wait. */
const MAC_PARTS = 5;

type Lane = "parallel" | "desktop";
/** What journey-budget.ts prints, as far as this reads it. */
export type Placement = {
  mac: string[];
  linux: { lane: Lane; files: string }[];
  timingSource: string;
};

/** The files dealt one at a time into `count` parts, each file directly after one of its own `kind`, so every part gets an even share of each kind. */
function deal(files: readonly string[], count: number, kind: (file: string) => number): string[] {
  const ordered = files.toSorted((a, b) => kind(a) - kind(b));
  return Array.from({ length: count }, (_, at) =>
    ordered.filter((_file, index) => index % count === at).join(" "),
  );
}

/** The Mac's jobs, or none when one job holds it all, which journeys.yml then runs as upstream wrote it. */
export function macParts(
  files: readonly string[],
  edited: readonly string[],
): { part: string; suffix: string; files: string }[] {
  const again = files.filter((file) => edited.includes(file));
  const count = Math.min(MAC_PARTS, Math.ceil(again.length / EDITED_FILES_PER_MAC_PART));
  if (count < 2) return [];
  const kind = (file: string) =>
    (again.includes(file) ? 0 : 2) + (laneOf(file) === "desktop" ? 0 : 1);
  return deal(files, count, kind).map((part, at) => ({
    part: `${at + 1}/${count}`,
    suffix: `-${at + 1}`,
    files: part,
  }));
}

/**
 * The Linux parts on GitHub's machines when the files outgrow the PC's five
 * places, or none when those hold them. A serial file counts for more, as in
 * journey-budget.ts's own estimate.
 */
export function largeLinuxParts(
  files: readonly string[],
  edited: readonly string[],
): { lane: Lane; files: string }[] {
  const runs = (chosen: readonly string[]) => journeyRounds(chosen, edited).flat().length;
  const count = Math.min(HOSTED_PARTS, Math.ceil(runs(files) / FILE_RUNS_PER_LINUX_PART));
  if (count <= LINUX_PLACES) return [];
  const parallel = files.filter((file) => laneOf(file) === "parallel");
  const desktop = files.filter((file) => laneOf(file) === "desktop");
  const work = runs(desktop) / 0.6;
  const share = Math.round((count * runs(parallel)) / (runs(parallel) + work));
  // Each lane that holds a file takes one part at least.
  const first = Math.min(count - Number(desktop.length > 0), Math.max(Number(parallel.length > 0), share));
  const kind = (file: string) => (edited.includes(file) ? 0 : 1);
  return [
    ...deal(parallel, first, kind).map((part) => ({ lane: "parallel" as const, files: part })),
    ...deal(desktop, count - first, kind).map((part) => ({ lane: "desktop" as const, files: part })),
  ];
}

function main() {
  const value = (flag: string) => process.argv[process.argv.indexOf(flag) + 1] ?? "";
  const path = value("--placement");
  const placement = JSON.parse(readFileSync(path, "utf8")) as Placement;
  const named = placement.linux.flatMap((part) => part.files.split(" "));
  if (!named.length && !placement.mac.length) return;
  const edited = journeyComparison(value("--base") || "origin/main").changed;
  const mac = macParts(placement.mac, edited);
  // A batch's measured times already cut the parts to size, and the PC has no sixth place.
  const sized = placement.timingSource === "hosted" || !process.argv.includes("--hosted");
  const linux = sized ? [] : largeLinuxParts(named, edited);
  if (!mac.length && !linux.length) return;
  writeFileSync(
    path,
    JSON.stringify({ ...placement, macParts: mac, linux: linux.length ? linux : placement.linux }, null, 2),
  );
  const outputs = [
    ...(mac.length ? [`mac=${JSON.stringify(mac)}`] : []),
    // After journey-budget.ts's own lines: GitHub keeps the last value a step gives an output.
    ...(linux.length
      ? [
          `linux-count=${linux.length}`,
          `linux=${JSON.stringify({ include: linuxParts(linux) })}`,
        ]
      : []),
  ];
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${outputs.join("\n")}\n`);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `\nThis change is large, so its journeys run in ${linux.length || placement.linux.length} Linux and ${mac.length || 1} Mac parts in place of those above.\n`,
    );
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
