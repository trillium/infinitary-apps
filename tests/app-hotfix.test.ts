import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent (FORK-765, part hotfix-build): scripts/app-hotfix.sh builds the running bundle's own commit
// plus a reviewed fix, installs it beside, keeps the fix, prints the switch and never switches.
// A fix that does not apply cleanly stops with its files named; a fix that changes saved data
// stops and says the captain must be asked. It runs here on a scratch repository, a stand-in
// build and the real app-switch.sh install, under a scratch home.

vi.setConfig({ testTimeout: 60_000 });

const script = resolve("scripts/app-hotfix.sh");
const realSwitch = resolve("scripts/app-switch.sh");
const realFacts = resolve("scripts/saved-data-facts.mjs");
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
    plistXml({ CFBundleExecutable: "Infinitary", CFBundleShortVersionString: "0.8.18", CFBundleVersion: "0.8.18" }),
  );
  writeFileSync(join(path, "Contents/MacOS/Infinitary"), "#!/bin/bash\nexit 0\n");
  chmodSync(join(path, "Contents/MacOS/Infinitary"), 0o755);
  writeFileSync(join(path, "Contents/Resources/self-map.json"), JSON.stringify({ version, commit }));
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
  writeFileSync(join(repo, "src/core/storage/migrations.ts"), "export const MIGRATIONS = [1, 2];\n");
  writeFileSync(join(repo, "src/core/storage/knowledgeStore.ts"), "const MIGRATIONS = [1];\n");
  writeFileSync(join(repo, "src/core/storage/savedDataCompatibility.ts"), "export const PERSISTED_FORMAT_REVISION = 3;\n");
  writeFileSync(join(repo, "app.txt"), "one\ntwo\nthree\n");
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
  mkdirSync(w.apps, { recursive: true });
  mkdirSync(w.side, { recursive: true });
  mkdirSync(w.data, { recursive: true });
  makeBundle(join(w.apps, "Infinitary.app"), "0.8.18-fork.5", base);
  makeBundle(join(w.side, "Infinitary-0.8.18-fork.7.app"), "0.8.18-fork.7", base);
  makeBundle(join(root, "template.app"), "x", base);
  // The real install, with the signature checks stood in for.
  sh(join(root, "switch.sh"), `exec "${realSwitch}" "$@" --codesign true --verify-codesign true --facts '${join(root, "facts-same.sh")}'`);
  sh(join(root, "facts-real.sh"), `exec node "${realFacts}" "$@"`);
  sh(join(root, "facts-same.sh"), `echo '{"verdict":"same","sentence":"same","target":{}}'`);
  sh(
    join(root, "build.sh"),
    `touch "${w.marker}"; mkdir -p dist/mac-universal; cp -R "${join(root, "template.app")}" dist/mac-universal/Infinitary.app; printf '{"version":"%s","commit":"%s"}' "$HOTFIX_VERSION" "$HOTFIX_COMMIT" > dist/mac-universal/Infinitary.app/Contents/Resources/self-map.json`,
  );
  return w;
}

function hotfix(w: ReturnType<typeof world>, commits: string[], extra: string[] = []) {
  return spawnSync(
    script,
    [
      "--name", "freeze", ...commits,
      "--app-dir", w.apps, "--side-dir", w.side, "--data-dir", w.data, "--repo", w.repo,
      "--work-dir", join(w.root, "hotfix"),
      "--app-switch", join(w.root, "switch.sh"),
      "--build", `bash "${join(w.root, "build.sh")}"`,
      "--verify-release", "true",
      ...extra,
    ],
    { encoding: "utf8", env: { ...GIT_ENV, HOME: w.root }, timeout: 45_000, killSignal: "SIGKILL" },
  );
}

describe.runIf(onMac)("scripts/app-hotfix.sh", () => {
  it("builds the running commit plus the fix, installs it beside as the next unused version, keeps the fix and never switches", () => {
    const w = world();
    const fix = w.edit("fix", "app.txt", "one\ntwo\nthree fixed\n");
    w.edit("later main work", "app.txt", "ONE\ntwo\nthree\n"); // main has moved on; the build must not carry it
    const r = hotfix(w, [fix]);
    expect(r.status, r.stderr + r.stdout).toBe(0);

    // fork.5 runs and fork.7 is already installed beside it, so the next unused number is 8.
    const installed = join(w.side, "Infinitary-0.8.18-fork.8.app");
    expect(existsSync(installed)).toBe(true);
    const map = JSON.parse(readFileSync(join(installed, "Contents/Resources/self-map.json"), "utf8"));
    expect(map.version).toBe("0.8.18-fork.8");
    // The built commit is the running commit plus the fix, not main.
    expect(git(w.repo, "rev-parse", `${map.commit}^`)).toBe(w.base);
    expect(git(w.repo, "show", `${map.commit}:app.txt`)).toBe("one\ntwo\nthree fixed");

    // The kept list names the hotfix commit, and the running bundle was not touched.
    expect(readFileSync(join(w.apps, ".switch/fixes"), "utf8")).toBe(`freeze: ${map.commit}\n`);
    expect(JSON.parse(readFileSync(join(w.apps, "Infinitary.app/Contents/Resources/self-map.json"), "utf8")).version).toBe("0.8.18-fork.5");
    expect(existsSync(join(w.apps, ".switch/last"))).toBe(false);

    // It prints the switch with all four flags and runs nothing.
    expect(r.stdout).toMatch(/switch '.*Infinitary-0\.8\.18-fork\.8\.app' --detach --wait-idle \d+ --wait-hold --force/);
    // The temporary worktree is gone.
    expect(readdirSync(join(w.root, "hotfix"))).toEqual([]);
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
    expect(readdirSync(w.side)).toEqual(["Infinitary-0.8.18-fork.7.app"]);
  });

  it("stops before building when the fix changes the saved data, and says the captain must be asked", () => {
    const w = world();
    const fix = w.edit("fix with a migration", "src/core/storage/migrations.ts", "export const MIGRATIONS = [1, 2, 3];\n");
    const r = hotfix(w, [fix], ["--facts", join(w.root, "facts-real.sh")]);
    expect(r.status).toBe(4);
    expect(r.stderr).toContain("the captain must be asked");
    expect(r.stderr).toContain("database (2 to 3 migrations)");
    expect(existsSync(w.marker)).toBe(false);
    expect(existsSync(join(w.apps, ".switch/fixes"))).toBe(false);
  });

  it("goes on when the real saved-data script says the fix leaves the data the same", () => {
    const w = world();
    const fix = w.edit("fix", "app.txt", "one\ntwo\nthree fixed\n");
    const r = hotfix(w, [fix], ["--facts", join(w.root, "facts-real.sh")]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("saved data:");
  });
});
