import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { OWN_PART_FILES } from "../scripts/reach-own-part.ts";
import { unitFiles } from "../scripts/unit-files.ts";
import { reachPart, reachParts, reachTimings } from "../scripts/unit-repeats.ts";

const LAUNCHER = "src/core/axi/connectorLauncher.test.ts";

// Intent (FORK-1322): the branch check's part that held connectorLauncher.test.ts nearly filled its hosted Linux
// machine's memory, so that file runs in a part of its own and every test is kept. The other files are the committed
// records' own, as a change that reaches them all selects them.
describe("a test file the branch check runs as a part of its own", () => {
  const timings = reachTimings();
  const others = Object.keys(timings).filter((file) => !OWN_PART_FILES.includes(file));

  it("takes a part no other file shares, beside the same parts the other files take without it", () => {
    const parts = reachParts([...others, LAUNCHER], timings);
    expect(reachPart(parts, `${parts.length}`)).toEqual([LAUNCHER]);
    expect(parts.slice(0, -1)).toEqual(reachParts(others, timings));
    expect(parts.flat().toSorted()).toEqual([...others, LAUNCHER].toSorted());
  });

  it("is the only part of a change that reaches nothing else", () => {
    expect(reachParts([LAUNCHER], timings)).toEqual([[LAUNCHER]]);
  });

  it("names test files that exist, so a renamed one cannot rejoin the others unseen", () => {
    expect(unitFiles(resolve(import.meta.dirname, ".."))).toEqual(
      expect.arrayContaining([...OWN_PART_FILES]),
    );
  });
});
