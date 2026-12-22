import { describe, expect, it } from "vitest";
import {
  GITHUB_APACHE,
  GITHUB_MIT,
  GITHUB_PRIVATE_MIT,
  GITHUB_UNLICENSED,
  GITLAB_MIT,
  GITLAB_OTHER,
} from "../../../tests/helpers/projectLicenses";
import {
  githubProjectLicense,
  gitlabProjectLicense,
  isOpenProject,
  type LicensedProject,
  OpenProjects,
} from "./openProjects";

/**
 * Intent: OpenCode's free models whose providers may train on prompts take
 * work only on MIT-licensed open-source projects. Open means public with a
 * license the host names MIT; anything else, unknown included, is not.
 */

describe("a project's license, as its host answers", () => {
  it("reads a public project GitHub or GitLab names MIT as open", () => {
    const github = githubProjectLicense(GITHUB_MIT);
    const gitlab = gitlabProjectLicense(GITLAB_MIT);
    expect(github).toEqual({ visibility: "public", license: "MIT" });
    expect(gitlab).toEqual({ visibility: "public", license: "mit" });
    expect(
      [github, gitlab].map((license) => license !== undefined && isOpenProject(license)),
    ).toEqual([true, true]);
  });

  it("reads a private project, another license or none as not open", () => {
    const verdicts = [
      githubProjectLicense(GITHUB_PRIVATE_MIT),
      githubProjectLicense(GITHUB_APACHE),
      githubProjectLicense(GITHUB_UNLICENSED),
      gitlabProjectLicense(GITLAB_OTHER),
      gitlabProjectLicense({ ...GITLAB_MIT, visibility: "internal" }),
    ].map((license) => (license ? isOpenProject(license) : "unread"));
    expect(verdicts).toEqual([false, false, false, false, false]);
  });

  it("reads an answer that names no visibility as unknown", () => {
    expect(githubProjectLicense({ full_name: "expressjs/express" })).toBeUndefined();
    expect(gitlabProjectLicense({ message: "404 Project Not Found" })).toBeUndefined();
  });
});

describe("which tasks' projects are open", () => {
  function projects(reads: Record<string, LicensedProject["read"]>, waitMs = 5_000) {
    return new OpenProjects({
      now: Date.now,
      waitMs,
      projectOf: (taskId) => {
        const read = reads[taskId];
        return read ? { key: taskId, read } : undefined;
      },
    });
  }

  it("is open once the host's answer says public MIT, and never for a task with no project", async () => {
    const open = projects({
      express: async () => githubProjectLicense(GITHUB_MIT),
      billing: async () => githubProjectLicense(GITHUB_PRIVATE_MIT),
    });
    expect(open.open("express")).toBe(false);
    await open.ask("express");
    await open.ask("billing");
    await open.ask("no-project");
    expect(["express", "billing", "no-project"].map((task) => open.open(task))).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("is not open when the host's read fails, or keeps routing waiting past its wait", async () => {
    let answer: (license: ReturnType<typeof githubProjectLicense>) => void = () => {};
    const open = projects(
      {
        failed: async () => {
          throw new Error("GitHub answered 502 to GET /repos/expressjs/express");
        },
        slow: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      },
      20,
    );
    await open.ask("failed");
    expect(open.open("failed")).toBe(false);
    await open.ask("slow");
    expect(open.open("slow")).toBe(false);
    answer(githubProjectLicense(GITHUB_MIT));
    await expect.poll(() => open.open("slow")).toBe(true);
  });
});
