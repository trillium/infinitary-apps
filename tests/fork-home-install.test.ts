import { execFileSync, spawn, spawnSync } from "node:child_process";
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

// Intent (FORK-159, part nightly-home-install): scripts/fork-home-install.sh compares the running
// bundle's commit with fork main and says nothing more when it holds main; when main is newer it
// builds it, verifies it, installs it beside, leaves the run agent's plist alone and starts the
// switch, which owns the rollback (tests/app-switch.test.ts). A saved-data change stops it.
// Intent (the hot swap plan's part "Switch builds by folder, never by rename"): the running build is
// the one in the folder the jobs start from, which app-switch.sh live names, and the clean-up after
// a switch leaves that build and any build a process still runs from where they are.
// It runs here on a scratch repository, a stand-in build and switch and the real app-switch.sh
// install, under a scratch home.

const BUDGET_MS = 60_000;
vi.setConfig({ testTimeout: BUDGET_MS });

const script = resolve("scripts/fork-home-install.sh");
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

const RUN_PLIST = "Library/LaunchAgents/com.getinfinitary.infinitary.run.plist";

/** A repository whose first commit is what the running bundle was built from; `main` is moved by advance(). */
function world() {
  const root = realpathSync(scratchDir("fork-home-install-"));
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
  writeFileSync(join(repo, "app.txt"), "one\n");
  writeFileSync(
    join(repo, "electron-builder.fork.yml"),
    "# electron-builder --mac dir --universal --config electron-builder.fork.yml\n",
  );
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD");
  const w = {
    root,
    repo,
    base,
    /** Commit a change on main. */
    advance(file: string, content: string) {
      writeFileSync(join(repo, file), content);
      git(repo, "commit", "-q", "-am", "main moves");
      return git(repo, "rev-parse", "HEAD");
    },
    apps: join(root, "work/app"),
    side: join(root, "work/app-side"),
    data: join(root, "data"),
    marker: join(root, "build-ran"),
    switched: join(root, "switch-args"),
  };
  // app-switch.sh reads saved-data-facts.mjs from the checkout it is given; these two stay untracked.
  mkdirSync(join(repo, "scripts"));
  copyFileSync(realFacts, join(repo, "scripts/saved-data-facts.mjs"));
  symlinkSync(realModules, join(repo, "node_modules"));
  mkdirSync(w.apps, { recursive: true });
  mkdirSync(w.side, { recursive: true });
  mkdirSync(w.data, { recursive: true });
  makeBundle(join(w.apps, "Infinitary.app"), "0.8.18+20261218.0900", base);
  makeBundle(join(root, "template.app"), "x", base);
  mkdirSync(join(root, "Library/LaunchAgents"), { recursive: true });
  writeFileSync(
    join(root, RUN_PLIST),
    plistXml({ Label: "com.getinfinitary.infinitary.run" }).replace(
      "</dict>",
      "<key>EnvironmentVariables</key><dict><key>ZETA_KEY</key><string>secret-value-1</string><key>ALPHA_KEY</key><string>secret-value-2</string></dict></dict>",
    ),
  );
  // The real install with the signature checks stood in for; a switch only records that it was asked.
  mkdirSync(join(root, "tool dir"));
  sh(
    join(root, "tool dir/switch.sh"),
    // No job is loaded on this scratch Mac: launchd answers nothing, and never the real one.
    `if [ "$1" = switch ]; then echo "$*" > "${w.switched}"; exit 0; fi\nexec "${realSwitch}" "$@" --codesign true --verify-codesign true --launchctl false`,
  );
  sh(
    join(root, "build.sh"),
    `touch "${w.marker}"; mkdir -p dist/mac-universal; cp -R "${join(root, "template.app")}" dist/mac-universal/Infinitary.app; printf '{"version":"%s","commit":"%s"}' "$HOTFIX_VERSION" "$HOTFIX_COMMIT" > dist/mac-universal/Infinitary.app/Contents/Resources/self-map.json`,
  );
  mkdirSync(join(root, "clock"));
  sh(
    join(root, "clock/date"),
    `[ "$*" = "+%Y%m%d.%H%M" ] && echo "\${AT:-20261222.0200}" || exec /bin/date "$@"`,
  );
  return w;
}

function install(w: ReturnType<typeof world>, extra: string[] = []) {
  return spawnSync(
    script,
    [
      "--remote",
      w.repo,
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
      env: { ...GIT_ENV, HOME: w.root, PATH: `${join(w.root, "clock")}:${process.env.PATH}` },
      timeout: waitCap(BUDGET_MS),
      killSignal: "SIGKILL",
    },
  );
}

describe.runIf(onMac)("scripts/fork-home-install.sh", () => {
  it("says the home runs fork main, and builds, installs and switches nothing, when the running commit holds main", () => {
    const w = world();
    const r = install(w);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout.trim().split("\n")).toHaveLength(1);
    expect(r.stdout).toContain("the home runs fork main");
    expect(existsSync(w.marker)).toBe(false);
    expect(existsSync(w.switched)).toBe(false);
    expect(readdirSync(w.side)).toEqual([]);
  });

  it("fails, never reads as current, when main cannot be fetched", () => {
    const w = world();
    const r = install(w, ["--branch", "no-such-branch"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("could not fetch no-such-branch");
  });

  it("--check reports newer main with status 10 and builds nothing", () => {
    const w = world();
    const main = w.advance("app.txt", "two\n");
    const r = install(w, ["--check"]);
    expect(r.status, r.stderr + r.stdout).toBe(10);
    expect(r.stdout).toContain(main);
    expect(existsSync(w.marker)).toBe(false);
  });

  it("builds a newer main, installs it beside the running bundle under the newest upstream version and starts the detached switch, leaving the run agent's plist as it was", () => {
    const w = world();
    const main = w.advance("app.txt", "two\n");
    git(w.repo, "tag", "v0.8.19", main);
    const plistBefore = readFileSync(join(w.root, RUN_PLIST), "utf8");
    const r = install(w);
    expect(r.status, r.stderr + r.stdout).toBe(0);

    const installed = join(w.side, "Infinitary-0.8.19+20261222.0200.app");
    const map = JSON.parse(
      readFileSync(join(installed, "Contents/Resources/self-map.json"), "utf8"),
    );
    expect(map).toEqual({ version: "0.8.19+20261222.0200", commit: main });
    expect(readFileSync(w.switched, "utf8")).toMatch(
      /^switch .*Infinitary-0\.8\.19\+20261222\.0200\.app --detach --wait-hold /,
    );
    // The running bundle is only ever replaced by the switch, which the stand-in did not run.
    expect(
      JSON.parse(
        readFileSync(join(w.apps, "Infinitary.app/Contents/Resources/self-map.json"), "utf8"),
      ).version,
    ).toBe("0.8.18+20261218.0900");
    expect(readFileSync(join(w.root, RUN_PLIST), "utf8")).toBe(plistBefore);
    expect(r.stdout).toContain("environment keys: ALPHA_KEY ZETA_KEY");
    expect(r.stdout + r.stderr).not.toContain("secret-value");
    expect(readdirSync(join(w.data, "work/fork-home-install"))).toEqual([]);
  });

  it("removes the build folder a killed run left behind and keeps the one a live run owns", () => {
    const w = world();
    w.advance("app.txt", "two\n");
    const work = join(w.data, "work/fork-home-install");
    const dead = join(work, "20261221-225440-2147483000");
    const live = join(work, `20261221-225440-${process.pid}`);
    mkdirSync(join(dead, "dist"), { recursive: true });
    mkdirSync(join(live, "dist"), { recursive: true });
    const r = install(w);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(existsSync(dead)).toBe(false);
    expect(existsSync(live)).toBe(true);
  });

  // Intent (FORK-1337, part publish-release; the captain's goal): a pinned release tag is cut without the
  // script exiting as current and without moving the home back, whether the tag is older than the running
  // build or sits on another line of history (a hotfix's).
  const TAG = "pre-merge-2026-12-27";
  const UPSTREAM_CFG = "ios/Infinitary/UpstreamRelease.xcconfig";

  /** The tag's commit carries upstream 0.8.17 and the home runs a later commit named 0.8.18. */
  function olderTagWorld() {
    const w = world();
    mkdirSync(join(w.repo, "ios/Infinitary"), { recursive: true });
    writeFileSync(join(w.repo, UPSTREAM_CFG), "INF_UPSTREAM_RELEASE = 0.8.17\n");
    git(w.repo, "add", "-A");
    git(w.repo, "commit", "-q", "-m", "upstream 0.8.17");
    const tagged = git(w.repo, "rev-parse", "HEAD");
    git(w.repo, "tag", TAG, tagged);
    writeFileSync(join(w.repo, UPSTREAM_CFG), "INF_UPSTREAM_RELEASE = 0.8.18\n");
    const newer = w.advance("app.txt", "two\n");
    makeBundle(join(w.apps, "Infinitary.app"), "0.8.18+20261221.0900", newer);
    return { w, tagged, newer };
  }

  it("builds a pinned tag older than the running build beside it under the tag's own upstream version, skips the saved-data gate, and never switches to it", () => {
    const { w, tagged } = olderTagWorld();
    // The home's data holds three migrations, which the older tag's two could not open: the gate would stop it.
    expect(git(w.repo, "show", `${tagged}:src/core/storage/migrations.ts`)).toContain("[1, 2]");
    execFileSync("sqlite3", [
      join(w.data, "firstmate.db"),
      "create table schema_migrations(version integer); insert into schema_migrations values (1),(2),(3);",
    ]);
    const r = install(w, ["--branch", TAG]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("is older than the running 0.8.18+20261221.0900");
    const installed = join(w.side, "Infinitary-0.8.17+20261222.0200.app");
    expect(
      JSON.parse(readFileSync(join(installed, "Contents/Resources/self-map.json"), "utf8")),
    ).toEqual({ version: "0.8.17+20261222.0200", commit: tagged });
    expect(existsSync(w.switched)).toBe(false);
    expect(
      JSON.parse(
        readFileSync(join(w.apps, "Infinitary.app/Contents/Resources/self-map.json"), "utf8"),
      ).version,
    ).toBe("0.8.18+20261221.0900");
    // The two lines it prints run as printed: folders quoted, the switch detached.
    expect(r.stdout).toContain("fork-publish-release.mjs");
    expect(r.stdout).toMatch(/switch .*Infinitary-0\.8\.17.*\.app --detach --wait-hold --force/);
    expect(r.stdout).toContain("tool\\ dir/switch.sh");
  });

  it("builds a pinned tag on another line of history beside the running build and never switches to it", () => {
    const w = world();
    const side = w.advance("app.txt", "hotfix\n");
    git(w.repo, "tag", TAG, side);
    git(w.repo, "reset", "-q", "--hard", w.base);
    const live = w.advance("app.txt", "main\n");
    makeBundle(join(w.apps, "Infinitary.app"), "0.8.20+20261221.0906", live);
    const r = install(w, ["--branch", TAG, "--core", "0.8.20"]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(existsSync(w.marker)).toBe(true);
    expect(existsSync(w.switched)).toBe(false);
  });

  it("switches to a pinned tag that descends from the running commit", () => {
    const w = world();
    const newer = w.advance("app.txt", "two\n");
    git(w.repo, "tag", TAG, newer);
    const r = install(w, ["--branch", TAG, "--core", "0.8.18"]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(existsSync(w.switched)).toBe(true);
  });

  it("--check on an older pinned tag says so, exits 0 and builds nothing", () => {
    const { w } = olderTagWorld();
    const r = install(w, ["--branch", TAG, "--check"]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("is older than the running build");
    expect(existsSync(w.marker)).toBe(false);
  });

  it("a pinned tag at the running commit still reads as current", () => {
    const w = world();
    git(w.repo, "tag", TAG, w.base);
    const r = install(w, ["--branch", TAG]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("the home runs fork");
    expect(existsSync(w.marker)).toBe(false);
  });

  it("fails, never reads as current, when the remote cannot be listed", () => {
    const { w } = olderTagWorld();
    const r = install(w, ["--branch", TAG, "--remote", join(w.root, "no-such-remote")]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("could not list");
    expect(existsSync(w.marker)).toBe(false);
  });

  it("starts the switch for a copy of main already installed without building again", () => {
    const w = world();
    const main = w.advance("app.txt", "two\n");
    makeBundle(join(w.side, "Infinitary-0.8.18+20261222.0100.app"), "0.8.18+20261222.0100", main);
    const r = install(w);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("not building again");
    expect(existsSync(w.marker)).toBe(false);
    expect(readFileSync(w.switched, "utf8")).toContain("Infinitary-0.8.18+20261222.0100.app");
  });

  it("refuses a build name that would not be newer than one already installed", () => {
    const w = world();
    w.advance("app.txt", "two\n");
    expect(install(w).status).toBe(0);
    // A second main commit in the same minute: the first one's installed copy stands in the way.
    w.advance("app.txt", "three\n");
    const again = install(w);
    expect(again.status).toBe(1);
    expect(again.stderr).toContain("would not be newer than 0.8.18+20261222.0200");
  });

  it("stops before building when main changes the saved data, and --accept-data-change goes on", () => {
    const w = world();
    w.advance("src/core/storage/migrations.ts", "export const MIGRATIONS = [1, 2, 3];\n");
    const r = install(w);
    expect(r.status).toBe(4);
    expect(r.stderr).toContain("The captain must be told");
    expect(r.stderr).toContain("database (2 to 3 migrations)");
    expect(existsSync(w.marker)).toBe(false);
    expect(existsSync(w.switched)).toBe(false);

    const accepted = install(w, ["--accept-data-change"]);
    expect(accepted.status, accepted.stderr + accepted.stdout).toBe(0);
    expect(existsSync(w.switched)).toBe(true);
  });

  it("stops with a reason that --accept-data-change cannot cure when main is behind the home's saved data", () => {
    const w = world();
    w.advance("src/core/storage/migrations.ts", "export const MIGRATIONS = [1];\n");
    // The home's record holds two migrations, which main's one cannot open.
    const db = join(w.data, "firstmate.db");
    execFileSync("sqlite3", [
      db,
      "create table schema_migrations(version integer); insert into schema_migrations values (1),(2);",
    ]);
    const r = install(w, ["--accept-data-change"]);
    expect(r.status, r.stderr + r.stdout).toBe(4);
    expect(r.stderr).toContain("cannot open the home's saved data");
    expect(r.stderr).toContain("--accept-data-change does not help");
    expect(existsSync(w.marker)).toBe(false);
  });

  it("stops with the unreadable fact named when main's saved-data facts cannot be read, and builds nothing", () => {
    const w = world();
    git(w.repo, "rm", "-q", "src/core/storage/migrations.ts");
    git(w.repo, "commit", "-q", "-m", "main loses its migrations list");
    const r = install(w, ["--accept-data-change"]);
    expect(r.status, r.stderr + r.stdout).toBe(4);
    expect(r.stderr).toContain("could not read a fact (unknown)");
    expect(r.stderr).toContain("--accept-data-change does not help");
    expect(existsSync(w.marker)).toBe(false);
    expect(readdirSync(w.side)).toEqual([]);
  });

  it("after a switch that answered, deletes the side builds older than the backup and keeps the backup, newer builds and a bundle a kept fix names", () => {
    const w = world();
    const keptFix = "f".repeat(40);
    const side = (name: string, version: string, commit = w.base) =>
      makeBundle(join(w.side, name), version, commit);
    side("Infinitary-0.8.18-fork.5.app", "0.8.18-fork.5");
    side("Infinitary-0.8.18+20261218.0200.app", "0.8.18+20261218.0200");
    side("Infinitary-0.8.18+20261219.0200.app", "0.8.18+20261219.0200", keptFix);
    side("Infinitary-0.8.18+20261220.0200.app", "0.8.18+20261220.0200");
    side("Infinitary-0.8.19+20261201.0200.app", "0.8.19+20261201.0200");
    mkdirSync(join(w.apps, ".switch"), { recursive: true });
    writeFileSync(join(w.apps, ".switch/fixes"), `freeze: ${keptFix}\n`);
    const run = join(w.apps, ".switch/20261221-020000-1");
    mkdirSync(run, { recursive: true });
    writeFileSync(
      join(run, "result.json"),
      JSON.stringify({
        state: "switched",
        replacedBundle: join(w.side, "Infinitary-0.8.18+20261220.0200.app"),
      }),
    );
    symlinkSync(run, join(w.apps, ".switch/last"));

    const r = install(w);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(readdirSync(w.side).sort()).toEqual([
      "Infinitary-0.8.18+20261219.0200.app",
      "Infinitary-0.8.18+20261220.0200.app",
      "Infinitary-0.8.19+20261201.0200.app",
    ]);
    expect(r.stdout).toContain("removing");
  });

  it("after a rollback, keeps the running build and a build a load run still runs from, though both are older than the backup", async () => {
    const w = world();
    const side = (version: string) => {
      const path = join(w.side, `Infinitary-${version}.app`);
      makeBundle(path, version, w.base);
      return path;
    };
    const idle = side("0.8.18+20261215.0200");
    const busy = side("0.8.18+20261216.0200");
    const running = side("0.8.18+20261217.0200");
    const backup = side("0.8.18+20261220.0200");
    // The rollback pointed the jobs at the older build and replaced the newer one.
    mkdirSync(join(w.apps, ".switch"), { recursive: true });
    symlinkSync(running, join(w.apps, ".switch/live"));
    const run = join(w.apps, ".switch/20261221-020000-1");
    mkdirSync(run, { recursive: true });
    writeFileSync(
      join(run, "result.json"),
      JSON.stringify({ state: "switched", replacedBundle: backup }),
    );
    symlinkSync(run, join(w.apps, ".switch/last"));
    // A load run started while that build ran, as the app starts one: a script under a shell.
    const loadRun = join(busy, "Contents/Resources/axi-bin/infinitary-load-run");
    mkdirSync(join(loadRun, ".."), { recursive: true });
    writeFileSync(loadRun, "#!/bin/bash\nsleep 60\n");
    const child = spawn("/bin/bash", [loadRun, "run"], { detached: true, stdio: "ignore" });
    child.unref();
    try {
      const r = install(w);
      expect(r.status, r.stderr + r.stdout).toBe(0);
      expect(readdirSync(w.side).sort()).toEqual([
        "Infinitary-0.8.18+20261216.0200.app",
        "Infinitary-0.8.18+20261217.0200.app",
        "Infinitary-0.8.18+20261220.0200.app",
      ]);
      expect(r.stdout).toContain(`removing ${idle}`);
      expect(r.stdout).toContain(`keeping ${busy} for now: a process still runs from it`);
    } finally {
      process.kill(child.pid ?? 0, "SIGKILL");
    }
    // Once the load run has ended, the next night takes that build too.
    await vi.waitFor(() =>
      expect(spawnSync("ps", ["-o", "stat=", "-p", String(child.pid)]).stdout.toString()).toMatch(
        /^(Z.*)?\s*$/,
      ),
    );
    expect(install(w).status).toBe(0);
    expect(readdirSync(w.side).sort()).toEqual([
      "Infinitary-0.8.18+20261217.0200.app",
      "Infinitary-0.8.18+20261220.0200.app",
    ]);
  });

  it("reads the running build from the folder the jobs start from, not from Infinitary.app in the app folder", () => {
    const w = world();
    const main = w.advance("app.txt", "two\n");
    // A switch by folder made main's build live; the build before it is still in the app folder.
    const live = join(w.side, "Infinitary-0.8.18+20261221.0200.app");
    makeBundle(live, "0.8.18+20261221.0200", main);
    mkdirSync(join(w.apps, ".switch"), { recursive: true });
    symlinkSync(live, join(w.apps, ".switch/live"));

    const r = install(w);

    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain(`the home runs fork main (running 0.8.18+20261221.0200 at ${main}`);
    expect(existsSync(w.marker)).toBe(false);
    expect(existsSync(w.switched)).toBe(false);
  });

  it("deletes nothing under --check, even after a switch that answered", () => {
    const w = world();
    makeBundle(join(w.side, "Infinitary-0.8.18+20261218.0200.app"), "0.8.18+20261218.0200", w.base);
    makeBundle(join(w.side, "Infinitary-0.8.18+20261220.0200.app"), "0.8.18+20261220.0200", w.base);
    const run = join(w.apps, ".switch/20261221-020000-1");
    mkdirSync(run, { recursive: true });
    writeFileSync(
      join(run, "result.json"),
      JSON.stringify({
        state: "switched",
        replacedBundle: join(w.side, "Infinitary-0.8.18+20261220.0200.app"),
      }),
    );
    symlinkSync(run, join(w.apps, ".switch/last"));
    w.advance("app.txt", "two\n");
    expect(install(w, ["--check"]).status).toBe(10);
    expect(readdirSync(w.side)).toHaveLength(2);
  });

  it("deletes nothing when the last switch did not end switched", () => {
    const w = world();
    makeBundle(join(w.side, "Infinitary-0.8.18+20261218.0200.app"), "0.8.18+20261218.0200", w.base);
    makeBundle(join(w.side, "Infinitary-0.8.18+20261220.0200.app"), "0.8.18+20261220.0200", w.base);
    const run = join(w.apps, ".switch/20261221-020000-1");
    mkdirSync(run, { recursive: true });
    writeFileSync(
      join(run, "result.json"),
      JSON.stringify({
        state: "rolled-back",
        replacedBundle: join(w.side, "Infinitary-0.8.18+20261220.0200.app"),
      }),
    );
    symlinkSync(run, join(w.apps, ".switch/last"));
    expect(install(w).status).toBe(0);
    expect(readdirSync(w.side)).toHaveLength(2);
  });

  it("prints how the last switch ended when it was not switched, even when the home runs main", () => {
    const w = world();
    const run = join(w.apps, ".switch/20261221-020000-1");
    mkdirSync(run, { recursive: true });
    writeFileSync(
      join(run, "result.json"),
      JSON.stringify({ state: "rolled-back", reason: "the new build did not answer" }),
    );
    symlinkSync(run, join(w.apps, ".switch/last"));
    const r = install(w);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("the last switch ended rolled-back");
    expect(r.stdout).toContain("the new build did not answer");
  });

  it("stops when the release check refuses the build and installs nothing", () => {
    const w = world();
    w.advance("app.txt", "two\n");
    const r = install(w, ["--verify-release", "exit 1"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("the release check refused the build");
    expect(readdirSync(w.side)).toEqual([]);
    expect(existsSync(w.switched)).toBe(false);
  });

  it("stops when the build fails and installs nothing", () => {
    const w = world();
    w.advance("app.txt", "two\n");
    const r = install(w, ["--build", "exit 1"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("the build failed");
    expect(readdirSync(w.side)).toEqual([]);
    expect(existsSync(w.switched)).toBe(false);
  });
});
