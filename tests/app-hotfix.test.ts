import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { waitCap } from "./helpers/loadClock.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent (FORK-765, part hotfix-build): scripts/app-hotfix.sh builds the running bundle's own commit
// plus a reviewed fix, installs it beside, keeps the fix, prints the switch and never switches.
// A fix that does not apply cleanly stops with its files named; a fix that changes saved data
// stops and says the captain must be asked. It runs here on a scratch repository, a stand-in
// build and the real app-switch.sh install, under a scratch home.

const BUDGET_MS = 60_000;
vi.setConfig({ testTimeout: BUDGET_MS });
// spawnSync holds the event loop, so the test's own limit cannot end a script that hangs: the
// script carries the wall cap the test's budget gets (docs/test-cohorts.md, "Budgets"), not a
// wall-clock limit of its own, which would end a script a busy Mac is only holding.
const SCRIPT_MS = waitCap(BUDGET_MS);

const script = resolve("scripts/app-hotfix.sh");
const realSwitch = resolve("scripts/app-switch.sh");
const realFacts = resolve("scripts/saved-data-facts.mjs");
const realModules = resolve("node_modules");
const onMac = process.platform === "darwin";

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "t@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "t@example.invalid",
};

function git(repo: string, ...args: string[]) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", env: GIT_ENV }).trim();
}

function plistXml(entries: Record<string, string>) {
  const body = Object.entries(entries)
    .map(([k, v]) => `<key>${k}</key><string>${v}</string>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>${body}</dict></plist>`;
}

function makeBundle(path: string, version: string, commit: string) {
  mkdirSync(join(path, "Contents/MacOS"), { recursive: true });
  mkdirSync(join(path, "Contents/Resources"), { recursive: true });
  writeFileSync(
    join(path, "Contents/Info.plist"),
    plistXml({
      CFBundleExecutable: "Infinitary",
      CFBundleShortVersionString: "0.8.18",
      CFBundleVersion: "0.8.18",
    }),
  );
  writeFileSync(join(path, "Contents/MacOS/Infinitary"), "#!/bin/bash\nexit 0\n");
  chmodSync(join(path, "Contents/MacOS/Infinitary"), 0o755);
  writeFileSync(
    join(path, "Contents/Resources/self-map.json"),
    JSON.stringify({ version, commit }),
  );
  const fw = join(path, "Contents/Frameworks/Electron Framework.framework");
  mkdirSync(join(fw, "Resources"), { recursive: true });
  writeFileSync(join(fw, "Electron Framework"), "binary");
  chmodSync(join(fw, "Electron Framework"), 0o755);
  writeFileSync(join(fw, "Resources/Info.plist"), plistXml({ CFBundleVersion: "43.8.13" }));
  const helper = join(path, "Contents/Frameworks/Infinitary Helper.app");
  mkdirSync(join(helper, "Contents/MacOS"), { recursive: true });
  writeFileSync(
    join(helper, "Contents/Info.plist"),
    plistXml({ CFBundleExecutable: "Infinitary Helper", CFBundleVersion: "0.8.18" }),
  );
  writeFileSync(join(helper, "Contents/MacOS/Infinitary Helper"), "helper");
  chmodSync(join(helper, "Contents/MacOS/Infinitary Helper"), 0o755);
}

function sh(path: string, body: string) {
  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
}

/** A repository whose first commit is what the running bundle was built from, plus a later main commit. */
function world() {
  const root = realpathSync(scratchDir("app-hotfix-"));
  const repo = join(root, "repo");
  mkdirSync(join(repo, "src/core/storage"), { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  writeFileSync(
    join(repo, "src/core/storage/migrations.ts"),
    "export const MIGRATIONS = [1, 2];\n",
  );
  writeFileSync(join(repo, "src/core/storage/knowledgeStore.ts"), "const MIGRATIONS = [1];\n");
  writeFileSync(
    join(repo, "src/core/storage/savedDataCompatibility.ts"),
    "export const PERSISTED_FORMAT_REVISION = 3;\n",
  );
  writeFileSync(join(repo, "app.txt"), "one\ntwo\nthree\n");
  writeFileSync(
    join(repo, "electron-builder.fork.yml"),
    "# electron-builder --mac dir --universal --config electron-builder.fork.yml\n",
  );
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD");
  const edit = (msg: string, file: string, content: string, from = base) => {
    git(repo, "checkout", "-q", "--detach", from);
    writeFileSync(join(repo, file), content);
    git(repo, "commit", "-q", "-am", msg);
    return git(repo, "rev-parse", "HEAD");
  };
  const w = {
    root,
    repo,
    base,
    edit,
    apps: join(root, "work/app"),
    side: join(root, "work/app-side"),
    data: join(root, "data"),
    marker: join(root, "build-ran"),
  };
  // app-switch.sh reads saved-data-facts.mjs from the checkout it is given; these two stay untracked.
  mkdirSync(join(repo, "scripts"));
  copyFileSync(realFacts, join(repo, "scripts/saved-data-facts.mjs"));
  symlinkSync(realModules, join(repo, "node_modules"));
  mkdirSync(w.apps, { recursive: true });
  mkdirSync(w.side, { recursive: true });
  mkdirSync(w.data, { recursive: true });
  makeBundle(join(w.apps, "Infinitary.app"), "0.8.18-fork.5", base);
  makeBundle(join(w.side, "Infinitary-0.8.18+20261218.0900.app"), "0.8.18+20261218.0900", base);
  makeBundle(join(root, "template.app"), "x", base);
  // The real install, with the signature checks stood in for.
  // The tool folder has a space in its name, as a crewmate's working copy under Application Support does.
  mkdirSync(join(root, "tool dir"));
  sh(
    join(root, "tool dir/switch.sh"),
    `exec "${realSwitch}" "$@" --codesign true --verify-codesign true`,
  );
  sh(
    join(root, "build.sh"),
    `touch "${w.marker}"; mkdir -p dist/mac-universal; cp -R "${join(root, "template.app")}" dist/mac-universal/Infinitary.app; printf '{"version":"%s","commit":"%s"}' "$HOTFIX_VERSION" "$HOTFIX_COMMIT" > dist/mac-universal/Infinitary.app/Contents/Resources/self-map.json`,
  );
  // The computer's clock stands at 2:30 PM for the one question the script asks it.
  mkdirSync(join(root, "clock"));
  sh(
    join(root, "clock/date"),
    `[ "$*" = "+%Y%m%d.%H%M" ] && echo "\${AT:-20261218.1430}" || exec /bin/date "$@"`,
  );
  return w;
}

function hotfix(
  w: ReturnType<typeof world>,
  commits: string[],
  extra: string[] = [],
  env: Record<string, string> = {},
) {
  return spawnSync(
    script,
    [
      "--name",
      "freeze",
      ...commits,
      "--app-dir",
      w.apps,
      "--side-dir",
      w.side,
      "--data-dir",
      w.data,
      "--repo",
      w.repo,
      "--app-switch",
      join(w.root, "tool dir/switch.sh"),
      "--build",
      `bash "${join(w.root, "build.sh")}"`,
      "--verify-release",
      "true",
      ...extra,
    ],
    {
      encoding: "utf8",
      env: {
        ...GIT_ENV,
        HOME: w.root,
        PATH: `${join(w.root, "clock")}:${process.env.PATH}`,
        ...env,
      },
      timeout: SCRIPT_MS,
      killSignal: "SIGKILL",
    },
  );
}

describe.runIf(onMac)("scripts/app-hotfix.sh", () => {
  it("builds the running commit plus the fix, installs it beside named by its date and time, keeps the fix and never switches", () => {
    const w = world();
    const fix = w.edit("fix", "app.txt", "one\ntwo\nthree fixed\n");
    w.edit("later main work", "app.txt", "ONE\ntwo\nthree\n"); // main has moved on; the build must not carry it
    const r = hotfix(w, [fix]);
    expect(r.status, r.stderr + r.stdout).toBe(0);

    // fork.5, named before names carried the time, runs; the build takes its upstream version.
    const installed = join(w.side, "Infinitary-0.8.18+20261218.1430.app");
    expect(existsSync(installed)).toBe(true);
    const map = JSON.parse(
      readFileSync(join(installed, "Contents/Resources/self-map.json"), "utf8"),
    );
    expect(map.version).toBe("0.8.18+20261218.1430");
    // The built commit is the running commit plus the fix, not main.
    expect(git(w.repo, "rev-parse", `${map.commit}^`)).toBe(w.base);
    expect(git(w.repo, "show", `${map.commit}:app.txt`)).toBe("one\ntwo\nthree fixed");

    // The kept list names the hotfix commit, and the running bundle was not touched.
    expect(readFileSync(join(w.apps, ".switch/fixes"), "utf8")).toBe(`freeze: ${map.commit}\n`);
    expect(
      JSON.parse(
        readFileSync(join(w.apps, "Infinitary.app/Contents/Resources/self-map.json"), "utf8"),
      ).version,
    ).toBe("0.8.18-fork.5");
    expect(existsSync(join(w.apps, ".switch/last"))).toBe(false);

    // It prints the switch with all four flags and runs nothing.
    expect(r.stdout).toMatch(
      /switch \S*Infinitary-0\.8\.18\+20261218\.1430\.app --detach --wait-idle \d+ --wait-hold --force/,
    );
    // The temporary worktree is gone.
    expect(readdirSync(join(w.data, "work/hotfix"))).toEqual([]);
  });

  it("refuses a name that would not read as newer than a build already there", () => {
    const w = world();
    const fix = w.edit("fix", "app.txt", "one\ntwo\nthree fixed\n");
    for (const at of ["20261218.0900", "20261217.2300"]) {
      const r = hotfix(w, [fix], [], { AT: at });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(`0.8.18+${at} would not be newer than 0.8.18+20261218.0900`);
    }
    const old = hotfix(w, [fix], ["--version", "0.8.18-fork.8"]);
    expect(old.status).toBe(2);
    expect(old.stderr).toContain("--version needs X.Y.Z+YYYYMMDD.HHMM");
    expect(existsSync(w.marker)).toBe(false);
  });

  it("stops at a commit that does not apply cleanly, naming its files, and builds nothing", () => {
    const w = world();
    const a = w.edit("fix a", "app.txt", "one\ntwo A\nthree\n");
    const b = w.edit("fix b", "app.txt", "one\ntwo B\nthree\n");
    const r = hotfix(w, [a, b]);
    expect(r.status).toBe(3);
    expect(r.stderr).toContain(b);
    expect(r.stderr).toContain("app.txt");
    expect(existsSync(w.marker)).toBe(false);
    expect(readdirSync(w.side)).toEqual(["Infinitary-0.8.18+20261218.0900.app"]);
  });

  it("stops before building when the fix changes the saved data, and says the captain must be asked", () => {
    const w = world();
    const fix = w.edit(
      "fix with a migration",
      "src/core/storage/migrations.ts",
      "export const MIGRATIONS = [1, 2, 3];\n",
    );
    const r = hotfix(w, [fix]);
    expect(r.status).toBe(4);
    expect(r.stderr).toContain("the captain must be asked");
    expect(r.stderr).toContain("database (2 to 3 migrations)");
    expect(existsSync(w.marker)).toBe(false);
    expect(existsSync(join(w.apps, ".switch/fixes"))).toBe(false);
  });

  it("keeps the fix's pull request with it when given one, and says how to record it when not", () => {
    const w = world();
    const fix = w.edit("fix", "app.txt", "one\ntwo\nthree fixed\n");
    const r = hotfix(w, [fix], ["--pr", "322"]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    const commit = readFileSync(join(w.apps, ".switch/fixes"), "utf8").split(" ")[1];
    expect(readFileSync(join(w.apps, ".switch/fixes"), "utf8")).toBe(`freeze: ${commit} pr=322\n`);
    expect(r.stdout).toContain("pull request 322 is kept with the fix");
    expect(r.stdout).toMatch(
      /fork_settle-fixes\.mjs --app-dir \S+ --side-dir \S+ --data-dir \S+ --repo \S+/,
    );

    const w2 = world();
    const none = hotfix(w2, [w2.edit("fix", "app.txt", "one\ntwo\nthree fixed\n")]);
    expect(none.status, none.stderr + none.stdout).toBe(0);
    expect(readFileSync(join(w2.apps, ".switch/fixes"), "utf8")).not.toContain("pr=");
    expect(none.stdout).toMatch(/fix add \S+ [0-9a-f]{40} --pr <number>/);
  });

  it("refuses a pull request number that is not one before building anything", () => {
    const w = world();
    const fix = w.edit("fix", "app.txt", "one\ntwo\nthree fixed\n");
    const r = hotfix(w, [fix], ["--pr", "abc"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("--pr needs a pull request number");
    expect(existsSync(w.marker)).toBe(false);
  });

  it("stops when a build step fails, instead of carrying on to install what a later step left", () => {
    const w = world();
    const fix = w.edit("fix", "app.txt", "one\ntwo\nthree fixed\n");
    // pnpm install and electron-builder succeed; electron-vite fails in between. electron-builder leaves a bundle, as a build that skipped the failure would.
    const bin = join(w.root, "bin");
    mkdirSync(bin);
    sh(
      join(bin, "pnpm"),
      `case "$*" in *electron-vite*) exit 1 ;; *electron-builder*) mkdir -p dist/mac-universal; cp -R "${join(w.root, "template.app")}" dist/mac-universal/Infinitary.app; printf '{"version":"%s","commit":"%s"}' "$HOTFIX_VERSION" "$HOTFIX_COMMIT" > dist/mac-universal/Infinitary.app/Contents/Resources/self-map.json ;; esac; exit 0`,
    );
    // Scripts under scripts/ do nothing here; every other use of node is the real one.
    sh(
      join(bin, "node"),
      `case "$1" in scripts/*) exit 0 ;; *) exec "${process.execPath}" "$@" ;; esac`,
    );
    const r = spawnSync(
      script,
      [
        "--name",
        "freeze",
        fix,
        "--app-dir",
        w.apps,
        "--side-dir",
        w.side,
        "--data-dir",
        w.data,
        "--repo",
        w.repo,
        "--app-switch",
        join(w.root, "tool dir/switch.sh"),
        "--verify-release",
        "true",
      ],
      {
        encoding: "utf8",
        env: { ...GIT_ENV, HOME: w.root, PATH: `${bin}:${process.env.PATH}` },
        timeout: SCRIPT_MS,
        killSignal: "SIGKILL",
      },
    );
    expect(r.status, r.stderr + r.stdout).toBe(1);
    expect(r.stderr).toContain("the build failed");
    expect(readdirSync(w.side)).toEqual(["Infinitary-0.8.18+20261218.0900.app"]);
    expect(existsSync(join(w.apps, ".switch/fixes"))).toBe(false);
  });

  it("prints commands that run from a folder with a space in its name and name every folder", () => {
    const w = world();
    const fix = w.edit("fix", "app.txt", "one\ntwo\nthree fixed\n");
    const r = hotfix(w, [fix]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    const lines = r.stdout.split("\n").map((l) => l.trim());
    const sw = lines.find((l) => l.includes("tool\\ dir/switch.sh switch "));
    const rm = lines.find((l) => l.includes("tool\\ dir/switch.sh fix remove "));
    for (const line of [sw, rm]) {
      expect(line).toContain("tool\\ dir/switch.sh");
      for (const flag of ["--app-dir", "--side-dir", "--data-dir", "--repo"])
        expect(line).toContain(flag);
    }
    // The line for a rejected proof runs as printed and empties the kept list.
    const run = spawnSync("bash", ["-c", rm ?? ""], { encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
    expect(readFileSync(join(w.apps, ".switch/fixes"), "utf8")).toBe("");
  });

  it("says why git failed when a commit cannot be applied for a reason other than a conflict", () => {
    const w = world();
    const fix = w.edit("fix", "app.txt", "one\ntwo\nthree fixed\n");
    // A signing program that fails stops the cherry-pick's commit without any conflict. The test run
    // turns signing off in git's environment config (tests/helpers/runnerGitSettings.ts), which
    // outranks every settings file, so the case turns it on in entries after the run's, read last.
    const n = Number(process.env.GIT_CONFIG_COUNT ?? "0");
    const r = hotfix(w, [fix], [], {
      GIT_CONFIG_COUNT: String(n + 2),
      [`GIT_CONFIG_KEY_${n}`]: "commit.gpgsign",
      [`GIT_CONFIG_VALUE_${n}`]: "true",
      [`GIT_CONFIG_KEY_${n + 1}`]: "gpg.program",
      [`GIT_CONFIG_VALUE_${n + 1}`]: "false",
    });
    expect(r.status, r.stderr + r.stdout).toBe(1);
    expect(r.stderr).toContain("not by a conflict");
    expect(r.stderr).toMatch(/sign/i);
    expect(r.stderr).not.toContain("already there");
  });
});
