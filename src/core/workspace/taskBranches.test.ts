import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { APP_GIT_IDENTITY, git } from "./git";
import {
  deleteTaskBranch,
  markTaskBranch,
  taskBranches,
  taskOfBranch,
  unmarkTaskBranch,
} from "./taskBranches";

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

const TASKS = Array.from({ length: 20 }, (_, at) => `task-${at}`);

async function projectWithBranches(): Promise<string> {
  const repo = scratchDir("infinitary-task-marks-");
  await git(repo, ["init", "--quiet", "--initial-branch=main"]);
  writeFileSync(join(repo, "README.md"), "# Garden planner\n");
  await git(repo, ["add", "README.md"]);
  await git(repo, [...APP_GIT_IDENTITY, "commit", "--quiet", "-m", "docs: add the readme"]);
  for (const task of TASKS) await git(repo, ["branch", `inf/plan-beds-${task}`]);
  return repo;
}

// Outside request #1587: several tasks moved to one home at once each mark
// their branch in its `.git/config`, and git fails a second writer at once.
it("marks and unmarks many task branches of one project at once without a config lock failure (#1587)", async () => {
  const repo = await projectWithBranches();

  const marked = await Promise.allSettled(
    TASKS.map((task) => markTaskBranch(repo, `inf/plan-beds-${task}`, task)),
  );
  expect(marked.filter((result) => result.status === "rejected")).toEqual([]);
  for (const task of TASKS) expect(await taskOfBranch(repo, `inf/plan-beds-${task}`)).toBe(task);

  const unmarked = await Promise.allSettled(
    TASKS.map((task) => unmarkTaskBranch(repo, `inf/plan-beds-${task}`)),
  );
  expect(unmarked.filter((result) => result.status === "rejected")).toEqual([]);
  expect(await taskBranches(repo)).toEqual([]);
});

// Tasks of one repository starting together each mark their branch in its
// `.git/config`, and a closing task's branch deletion rewrites that file too.
// Git fails a second writer of the file at once instead of waiting, which left
// a task that started beside another unstarted.
const STARTING = Array.from({ length: 20 }, (_, at) => `task-${at}`);
const CLOSING = Array.from({ length: 10 }, (_, at) => `closed-${at}`);
const branchOf = (task: string) => `inf/battery-meter-${task}`;

async function project(): Promise<string> {
  const repo = scratchDir("infinitary-task-marks-");
  await git(repo, ["init", "--quiet", "--initial-branch=main"]);
  writeFileSync(join(repo, "README.md"), "# Garden planner\n");
  await git(repo, ["add", "README.md"]);
  await git(repo, [...APP_GIT_IDENTITY, "commit", "--quiet", "-m", "docs: add the readme"]);
  for (const task of [...STARTING, ...CLOSING]) await git(repo, ["branch", branchOf(task)]);
  return repo;
}

it("marks starting tasks' branches while closing tasks' branches are deleted", async () => {
  const repo = await project();
  for (const task of CLOSING) await markTaskBranch(repo, branchOf(task), task);

  const settled = await Promise.allSettled([
    ...CLOSING.map((task) => deleteTaskBranch(repo, branchOf(task))),
    ...STARTING.map((task) => markTaskBranch(repo, branchOf(task), task)),
  ]);

  expect(settled.filter((result) => result.status === "rejected")).toEqual([]);
  const marks = await git(repo, ["config", "--get-regexp", "^branch\\..*\\.infinitarytask$"]);
  expect(marks.split("\n").sort()).toEqual(
    STARTING.map((task) => `branch.${branchOf(task)}.infinitarytask ${task}`).sort(),
  );
});
