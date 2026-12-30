import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { configureBundledGit, hostEnv } from "../hostEnv";
import { resolveBundledGit } from "./bundledGit";
import { git } from "./git";

/**
 * The fork's ask behind .capabilities/dugite-git-2-56.md (fork pull request 436): the
 * fleet's pre-push hook "was skipped by crewmate pushes on a Mac". The rebuild on
 * v0.8.23 dropped the fork's own gitHooksOff files for upstream's, whose test shows a
 * configured hook that refuses a crewmate's push. This one shows the rest of the ask on
 * the git the app bundles, in a real repository: a crewmate's commit and push each run
 * the person's hooks, a hook file as well as a configured hook, and still land when
 * the hooks pass, while the app's own commit and push of the same repository run none.
 */
const REPO_ROOT = join(__dirname, "../../..");
const appGit = resolveBundledGit({ packaged: false, appDir: REPO_ROOT, resourcesDir: "" }, {});
const said = spawnSync(appGit?.binary ?? "git", ["--version"], { encoding: "utf8" }).stdout;
const [, major = 0, minor = 0] = (/(\d+)\.(\d+)/.exec(said) ?? []).map(Number);
/** Hooks set in the configuration are read from git 2.54 on. */
const readsConfiguredHooks = major > 2 || (major === 2 && minor >= 54);

beforeEach(() => configureBundledGit(appGit));
afterEach(() => {
  configureBundledGit(undefined);
  vi.unstubAllEnvs();
});

it.skipIf(!readsConfiguredHooks)(
  "runs the person's hook files and configured hooks on a crewmate's commit and push, and none on the app's own",
  async () => {
    const base = scratchDir("infinitary-fork-crew-hooks-");
    const [home, repo, remote] = ["home", "repo", "remote.git"].map((name) => join(base, name)) as [
      string,
      string,
      string,
    ];
    for (const dir of [home, repo]) mkdirSync(dir);
    const ran = join(base, "ran");
    const hook = (name: string) => {
      const path = join(home, `${name}.sh`);
      writeFileSync(path, `#!/bin/sh\necho ${name} >> '${ran}'\n`);
      chmodSync(path, 0o755);
      return path;
    };
    const settings = join(home, ".gitconfig");
    writeFileSync(
      settings,
      [
        "[user]\n\tname = Person\n\temail = person@localhost\n",
        `[hook "push-guard"]\n\tcommand = '${hook("configured-pre-push")}'\n\tevent = pre-push\n`,
        `[hook "commit-guard"]\n\tcommand = '${hook("configured-pre-commit")}'\n\tevent = pre-commit\n`,
      ].join(""),
    );
    vi.stubEnv("HOME", home);
    vi.stubEnv("GIT_CONFIG_GLOBAL", settings);
    // What a crewmate's command runs with: the app's environment for the programs it starts.
    const crewmate = (line: string) =>
      spawnSync("/bin/sh", ["-c", line], { cwd: repo, env: hostEnv(), encoding: "utf8" });
    const heard = () => (existsSync(ran) ? readFileSync(ran, "utf8").trim().split("\n") : []);
    const landed = (branch: string) => existsSync(join(remote, "refs", "heads", branch));

    const made = crewmate(
      `git init -q --bare '${remote}' && git init -q -b main . && git remote add origin '${remote}'`,
    );
    expect(made.stderr).toBe("");
    // The repository's own hook files, as a project's setup installs them.
    for (const event of ["pre-commit", "pre-push"]) {
      const path = join(repo, ".git", "hooks", event);
      writeFileSync(path, `#!/bin/sh\necho file-${event} >> '${ran}'\n`);
      chmodSync(path, 0o755);
    }

    writeFileSync(join(repo, "a.txt"), "one\n");
    const commit = crewmate("git add a.txt && git commit -q -m one");
    expect(commit.status, commit.stderr).toBe(0);
    expect(heard().sort()).toEqual(["configured-pre-commit", "file-pre-commit"]);

    const push = crewmate("git push -q origin main");
    expect(push.status, push.stderr).toBe(0);
    expect(landed("main")).toBe(true);
    expect(heard().sort()).toEqual([
      "configured-pre-commit",
      "configured-pre-push",
      "file-pre-commit",
      "file-pre-push",
    ]);

    // The app's own steps on the same repository and the same settings run none of them.
    writeFileSync(join(repo, "a.txt"), "two\n");
    await git(repo, ["add", "a.txt"]);
    await git(repo, ["commit", "--quiet", "-m", "two"]);
    await git(repo, ["push", "--quiet", "origin", "main:app"]);
    expect(landed("app")).toBe(true);
    expect(heard()).toHaveLength(4);
  },
);
