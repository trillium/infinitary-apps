import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import reachConfig from "../scripts/reach.vitest.config.ts";
import { OWN_PART_FILES } from "../scripts/reach-own-part.ts";
import { unitFiles } from "../scripts/unit-files.ts";
import { reachArgs, reachPart, reachParts, reachTimings } from "../scripts/unit-repeats.ts";
import vitestConfig from "../vitest.config.ts";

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

// Intent (FORK-1322): four integration files at once nearly filled the hosted Linux machine's memory in the branch
// check, on the part connectorLauncher.test.ts left as on the one that held it, so at most two run at once there.
describe("the integration files the branch check runs at once", () => {
  const settings = (config: Pick<typeof vitestConfig, "test">) =>
    (config.test?.projects ?? []).map((project) => {
      if (typeof project !== "object" || !("test" in project))
        throw new Error("a project is written out");
      return { name: project.test?.name, project };
    });

  it("are two, in the configuration the check's command names", () => {
    const args = reachArgs(["src/core/axi/connectorLauncher.test.ts"], "report.json");
    expect(args[args.indexOf("--config") + 1]).toBe("scripts/reach.vitest.config.ts");
    const integration = settings(reachConfig).find(({ name }) => name === "integration");
    expect(integration?.project.test?.maxWorkers).toBe(2);
  });

  it("change nothing else of how the tests run", () => {
    const others = (config: Pick<typeof vitestConfig, "test">) =>
      settings(config).map(({ name, project }) =>
        name === "integration"
          ? { ...project, test: { ...project.test, maxWorkers: undefined } }
          : project,
      );
    expect(others(reachConfig)).toEqual(others(vitestConfig));
    expect({ ...reachConfig.test, projects: [] }).toEqual({ ...vitestConfig.test, projects: [] });
    expect({ ...reachConfig, test: {} }).toEqual({ ...vitestConfig, test: {} });
  });
});
