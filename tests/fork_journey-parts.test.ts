import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { largeLinuxParts, macParts } from "../scripts/fork_journey-parts.ts";
import { budget, laneOf } from "../scripts/journey-budget.ts";
import {
  loadYamlFile,
  type WorkflowStep,
  workflowString,
  workflowValue,
} from "./helpers/releaseWorkflows";

// Intent: the fork merges a whole upstream release as one change, and its run must end inside the 90 minutes each
// journey job has. Pull request 569's did not: run 53231234958 named 574 journeys, 62 of them edited, for five Linux
// jobs and one Mac job, and the Mac job ran out of its time with no failed test.
// The fixture holds that run's journeys with each one's time on GitHub's Ubuntu in the fork's full run 53181933187,
// null for the 16 that run has no time for.
const release = JSON.parse(
  readFileSync(
    new URL("./fixtures/journey-timing/fork_upstream-release.json", import.meta.url),
    "utf8",
  ),
) as { linuxMs: Record<string, number | null>; edited: string[] };
const named = Object.keys(release.linuxMs);
/** For a journey that run has no time for: above either lane's middle time there, 48 and 17 seconds. */
const UNREAD_MS = 60_000;
/** source-journeys.yml's limits on a request's part: each Playwright run's, and the whole step's. */
const ROUND_MINUTES = 75;
const STEP_MINUTES = 90;

/** Where journey-budget.ts places the files, in five parts at most. */
const ordinaryParts = (files: readonly string[], edited: readonly string[]) =>
  budget(
    new Map(files.map((file) => [file, ["the change selects this journey"]])),
    new Map(),
    () => false,
    false,
    [],
    false,
    "linux",
    [],
    edited,
  ).linux;
/** A part's three rounds in minutes on a machine 13% slower than that run's: serial journeys add up, parallel ones share four workers and end with the longest. */
const rounds = (part: { lane: string; files: string }, edited: readonly string[]) => {
  const files = part.files.split(" ");
  const again = files.filter((file) => edited.includes(file));
  return [files, again, again].map((round) => {
    const ms = round.map((file) => release.linuxMs[file] ?? UNREAD_MS);
    const sum = ms.reduce((total, each) => total + each, 0);
    return ((part.lane === "desktop" ? sum : sum / 4 + Math.max(0, ...ms)) * 1.13) / 60_000;
  });
};
const fits = (part: { lane: string; files: string }, edited: readonly string[]) => {
  const minutes = rounds(part, edited);
  return (
    Math.max(...minutes) <= ROUND_MINUTES &&
    minutes.reduce((total, round) => total + round, 0) <= STEP_MINUTES
  );
};

describe("the Linux parts of an upstream release's run", () => {
  it("fits every part in its time limits, where five parts did not", () => {
    const five = ordinaryParts(named, release.edited);
    expect(five.filter((part) => !fits(part, release.edited)).map((part) => part.lane)).toEqual([
      "parallel",
    ]);
    const parts = largeLinuxParts(named, release.edited);
    // 574 files and two more rounds of 62, at 40 to a part.
    expect(parts).toHaveLength(18);
    expect(parts.filter((part) => !fits(part, release.edited))).toEqual([]);
    expect(parts.flatMap((part) => part.files.split(" ")).toSorted()).toEqual(named.toSorted());
    for (const part of parts)
      expect(new Set(part.files.split(" ").map(laneOf))).toEqual(new Set([part.lane]));
  });

  it("fits every part when the release edits every journey, in the most parts a request starts", () => {
    const parts = largeLinuxParts(named, named);
    expect(parts).toHaveLength(20);
    expect(parts.filter((part) => !fits(part, named))).toEqual([]);
  });

  // The fork's pull requests 583 and 554 named 65 and 125 journeys, and each of their five parts was well inside its limits.
  it("leaves an ordinary change in the parts it had, each inside its limits", () => {
    for (const count of [65, 125]) {
      const files = named.slice(0, count);
      const edited = files.slice(0, 20);
      expect(largeLinuxParts(files, edited), `${count} journeys`).toEqual([]);
      expect(ordinaryParts(files, edited).filter((part) => !fits(part, edited))).toEqual([]);
    }
  });

  it("splits a large change whose files are all in one lane", () => {
    for (const lane of ["parallel", "desktop"]) {
      const files = named.filter((file) => laneOf(file) === lane);
      const parts = largeLinuxParts(files, files);
      expect(new Set(parts.map((part) => part.lane))).toEqual(new Set([lane]));
      expect(parts.every((part) => part.files)).toBe(true);
      expect(parts.flatMap((part) => part.files.split(" ")).toSorted()).toEqual(files.toSorted());
    }
  });
});

describe("the Mac parts of an upstream release's run", () => {
  const filesOf = (parts: { files: string }[]) => parts.map((part) => part.files.split(" "));
  const editedIn = (files: readonly string[], lane?: string) =>
    files.filter((file) => release.edited.includes(file) && (!lane || laneOf(file) === lane));

  it("shares the edited journeys of each lane evenly over four jobs, each journey in one", () => {
    const files = filesOf(macParts(named, release.edited));
    expect(files.map((part) => editedIn(part).length)).toEqual([16, 16, 15, 15]);
    // 39 of them run one at a time, the slower lane.
    expect(files.map((part) => editedIn(part, "desktop").length)).toEqual([10, 10, 10, 9]);
    expect(files.flat().toSorted()).toEqual(named.toSorted());
  });

  it("splits past twenty edited journeys, however many it names", () => {
    expect(macParts(named, release.edited.slice(0, 20))).toEqual([]);
    expect(macParts(named, release.edited.slice(0, 21))).toHaveLength(2);
  });

  // GitHub starts five Mac jobs at once for a personal account's repository.
  it("starts at most five jobs when the release edits every journey", () => {
    const files = filesOf(macParts(named, named));
    expect(files).toHaveLength(5);
    expect(files.flat().toSorted()).toEqual(named.toSorted());
  });

  it("runs each part's files in a job of its own name and artifacts, and a lone job as before", () => {
    const journeys = loadYamlFile(".github/workflows/journeys.yml") as {
      jobs: Record<
        string,
        { name?: string; strategy?: { matrix: { include: string } }; steps: WorkflowStep[] }
      >;
    };
    const mac = journeys.jobs["affected-journeys"];
    const files = "tests/e2e/devices.spec.ts tests/e2e/critical-path.spec.ts";
    const split = [
      { part: "1/2", suffix: "-1", files: "tests/e2e/devices.spec.ts" },
      { part: "2/2", suffix: "-2", files: "tests/e2e/critical-path.spec.ts" },
    ];
    const jobs = (chosen: Record<string, string>, handed: boolean) => {
      const contexts = {
        inputs: { trigger: "Branch push", placement: handed ? JSON.stringify(chosen) : "" },
        needs: { "choose-journeys": { outputs: handed ? {} : chosen } },
      };
      const entries = workflowValue(mac?.strategy?.matrix.include ?? "", contexts) as Record<
        string,
        string
      >[];
      // Run 53279226780: GitHub started no Mac job for the entry {}, "Matrix include mapping does not contain any values".
      expect(entries.filter((entry) => Object.keys(entry).length === 0)).toEqual([]);
      return entries.map((matrix) => {
        const read = (template: unknown) =>
          workflowString(String(template), { ...contexts, matrix });
        return [
          read(mac?.name),
          read(mac?.steps.find((step) => step.id === "e2e")?.env?.FILES),
          ...(mac?.steps ?? [])
            .filter((step) => step.uses?.startsWith("actions/upload-artifact@"))
            .map((step) => read(step.with?.name)),
        ];
      });
    };
    for (const handed of [true, false]) {
      expect(jobs({ files }, handed)).toEqual([
        ["Branch push · Selected app journeys (Mac)", files, "e2e-alone-mac", "journeys-failures"],
      ]);
      expect(jobs({ files, mac: JSON.stringify(split) }, handed)).toEqual([
        [
          "Branch push · Selected app journeys (Mac; part 1/2)",
          "tests/e2e/devices.spec.ts",
          "e2e-alone-mac-1",
          "journeys-failures-1",
        ],
        [
          "Branch push · Selected app journeys (Mac; part 2/2)",
          "tests/e2e/critical-path.spec.ts",
          "e2e-alone-mac-2",
          "journeys-failures-2",
        ],
      ]);
    }
  });
});
