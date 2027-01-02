/**
 * Clears the project copies ended phone comparisons left in the computer's temp folder.
 *
 * A comparison of an earlier version writes a whole checkout with its packages (`versionTree` in
 * phone-files.ts), 3.4 GB on Linux. A cancelled job's runner kills it before it can remove that
 * copy, and a self-hosted runner's temp folder outlives the job, so phone.yml's `request` job
 * runs this before its own comparison and again when it is cancelled.
 *
 * Needs no installed package: it runs before the job's install.
 */
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearAbandoned, ownerAlive, warnKept } from "../tests/helpers/runTempRoot.ts";
import { RUNS_DIR_NAME } from "./command-scratch.ts";

/** A comparison's copy, or one a clearing took by its own process number and was killed over. */
const COPY = /^(?:swept-(\d+)-)?phonefiles-(\d+)-/;

function copies(runsDir: string): string[] {
  try {
    return readdirSync(runsDir).filter((name) => COPY.test(name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

const runsDir = join(tmpdir(), RUNS_DIR_NAME);
for (const name of copies(runsDir)) {
  const [, clearing, comparing] = COPY.exec(name) ?? [];
  const owner = Number(clearing ?? comparing);
  if (ownerAlive(owner)) {
    console.log(`Kept ${join(runsDir, name)}: process ${owner} still runs.`);
    continue;
  }
  console.log(`Clearing ${join(runsDir, name)}: process ${owner} has ended.`);
  try {
    clearAbandoned(runsDir, name);
  } catch (error) {
    // Such as another account's folder: this request can still compare beside it.
    warnKept(join(runsDir, name), error);
  }
}
