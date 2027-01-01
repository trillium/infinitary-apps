import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { RUN_NUMBER_FILE, takeRunNumber } from "./fork_runNumber";

/**
 * The run number (the fork's hot swap plan, 2026-12-30, part 5: "each app start
 * says its run number, kept in a file beside the record, and the host answers
 * only the highest it has seen").
 */

test("each start takes the next number, past any a living host has heard", async () => {
  const dataDir = scratchDir("infinitary-run-number-");
  expect(await takeRunNumber(dataDir, [])).toBe(1);
  expect(await takeRunNumber(dataDir, [])).toBe(2);
  // The file is lost while a host that heard start 2 lives: a start numbered 1 would be refused.
  rmSync(join(dataDir, RUN_NUMBER_FILE));
  expect(await takeRunNumber(dataDir, [2])).toBe(3);
});
