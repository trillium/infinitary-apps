import { resolve } from "node:path";
import { expect, it } from "vitest";
import { ledgerFromReports } from "../scripts/read-ledger.ts";
import { unitFiles } from "../scripts/unit-files.ts";
import { directUnitReach } from "../scripts/unit-reach.ts";

const root = resolve(import.meta.dirname, "..");
// The committed ledger is rebuilt from what each test read, so a later rebuild could choose the test without the row.
const noReads = ledgerFromReports([], undefined, () => true, unitFiles(root));

// FORK-2288: these two journeys open a browser of their own and were missing from the batch confirm's
// Chromium list, and their pull requests never ran the test that refuses that.
it("selects the batch confirm's Chromium test for a changed journey, and not for a journey's helper", () => {
  const confirm = ["tests/batch-confirm-action.test.ts"];
  for (const journey of [
    "tests/e2e/fork_browser-ask-file-stays.spec.ts",
    "tests/e2e/fork_screen-moves.spec.ts",
  ])
    expect(directUnitReach([journey], confirm, root, "", noReads), journey).toEqual(confirm);
  expect(directUnitReach(["tests/e2e/launch.ts"], confirm, root, "", noReads)).toEqual([]);
});
