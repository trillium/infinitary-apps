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
const CLOSING = Array.from({ length: 10 }, (_, at) => `closed-${at}`);
const branchOf = (task: string) => `inf/plan-beds-${task}`;

async function projectWithBranches(): Promise<string> {
  const repo = scratchDir("infinitary-task-marks-");
  await git(repo, ["init", "--quiet", "--initial-branch=main"]);
  writeFileSync(join(repo, "README.md"), "# Garden planner\n");
  await git(repo, ["add", "README.md"]);
  await git(repo, [...APP_GIT_IDENTITY, "commit", "--quiet", "-m", "docs: add the readme"]);
  for (const task of [...TASKS, ...CLOSING]) await git(repo, ["branch", branchOf(task)]);
  return repo;
}

// Outside request #1587: several tasks moved to one home at once each mark
// their branch in its `.git/config`, and git fails a second writer at once.
it("marks and unmarks many task branches of one project at once without a config lock failure (#1587)", async () => {
  const repo = await projectWithBranches();

  const marked = await Promise.allSettled(
    TASKS.map((task) => markTaskBranch(repo, branchOf(task), task)),
  );
  expect(marked.filter((result) => result.status === "rejected")).toEqual([]);
  for (const task of TASKS) expect(await taskOfBranch(repo, branchOf(task))).toBe(task);

  const unmarked = await Promise.allSettled(
    TASKS.map((task) => unmarkTaskBranch(repo, branchOf(task))),
  );
  expect(unmarked.filter((result) => result.status === "rejected")).toEqual([]);
  expect(await taskBranches(repo)).toEqual([]);
});

// A closing task's branch deletion rewrites `.git/config` too, and `git branch -D`
// that loses the lock still exits 0 and leaves the branch's mark behind.
it("marks starting tasks' branches while closing tasks' branches are deleted", async () => {
  const repo = await projectWithBranches();
  for (const task of CLOSING) await markTaskBranch(repo, branchOf(task), task);

  const settled = await Promise.allSettled([
    ...CLOSING.map((task) => deleteTaskBranch(repo, branchOf(task))),
    ...TASKS.map((task) => markTaskBranch(repo, branchOf(task), task)),
  ]);

  expect(settled.filter((result) => result.status === "rejected")).toEqual([]);
  const marks = await git(repo, ["config", "--get-regexp", "^branch\\..*\\.infinitarytask$"]);
  expect(marks.split("\n").sort()).toEqual(
    TASKS.map((task) => `branch.${branchOf(task)}.infinitarytask ${task}`).sort(),
  );
});
