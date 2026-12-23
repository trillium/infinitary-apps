import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent: the captain's ask for FORK-1337's publish-release part - a running fork build with
// no release gets its tag pushed at its own commit and its release sent, once, through the
// forge tools; a tag that names other code is refused.

const SCRIPT = join(import.meta.dirname, "..", "scripts", "fork-publish-release.mjs");
const VERSION = "0.8.20+20261222.1433";
const TAG = `v${VERSION}`;

/**
 * Stands in for `infinitary-forge-axi`, printing the answers GitHub gave the fork's real reads
 * (status line, then the body's fields). Tags come from the scratch bare remote itself, so a
 * pushed tag is what the next read sees; releases are kept in a file and a POST is logged.
 */
const FORGE = `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const [verb, ...rest] = process.argv.slice(2);
const opt = (name) => rest[rest.indexOf(name) + 1];
const path = decodeURIComponent(opt("--path"));
const dir = process.env.STAND_IN_DIR;
const bare = dir + "/remote.git";
const out = (status, body) => console.log("status: " + status + "\\nok: " + (status < 300) + "\\nbody:\\n" + body);
const git = (...a) => execFileSync("git", ["-C", bare, ...a], { encoding: "utf8" }).trim();
const releases = () => (fs.existsSync(dir + "/releases.json") ? JSON.parse(fs.readFileSync(dir + "/releases.json", "utf8")) : []);
let m;
if (verb === "read" && (m = /\\/releases\\/tags\\/(.+)$/.exec(path))) {
  releases().includes(m[1]) ? out(200, "  tag_name: " + m[1]) : out(404, "  message: Not Found");
} else if (verb === "read" && (m = /\\/git\\/ref\\/tags\\/(.+)$/.exec(path))) {
  try {
    const sha = git("rev-parse", "refs/tags/" + m[1]);
    out(200, "  ref: refs/tags/" + m[1] + "\\n  object:\\n    sha: " + sha + "\\n    type: " + git("cat-file", "-t", sha));
  } catch { out(404, "  message: Not Found"); }
} else if (verb === "read" && (m = /\\/git\\/tags\\/(.+)$/.exec(path))) {
  out(200, "  object:\\n    sha: " + git("rev-parse", m[1] + "^{commit}") + "\\n    type: commit");
} else if (verb === "write" && /\\/releases$/.test(path) && opt("--method") === "POST") {
  const request = JSON.parse(opt("--body"));
  fs.appendFileSync(dir + "/posts.log", JSON.stringify(request) + "\\n");
  fs.writeFileSync(dir + "/releases.json", JSON.stringify([...releases(), request.tag_name]));
  out(201, "  tag_name: " + request.tag_name);
} else { out(500, "  message: unexpected " + verb + " " + path); }
`;

const sh = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function scratch() {
  const dir = scratchDir("fork-publish-");
  const bare = join(dir, "remote.git");
  const repo = join(dir, "checkout");
  sh(dir, "init", "--bare", "-b", "main", bare);
  sh(dir, "init", "-b", "main", repo);
  sh(repo, "config", "user.name", "Test");
  sh(repo, "config", "user.email", "test@example.com");
  writeFileSync(join(repo, "a.txt"), "one\n");
  sh(repo, "add", ".");
  sh(repo, "commit", "-m", "base");
  sh(repo, "remote", "add", "origin", bare);
  sh(repo, "push", "origin", "main");
  const forge = join(dir, "forge.cjs");
  writeFileSync(forge, FORGE);
  chmodSync(forge, 0o755);
  return { dir, bare, repo, forge };
}

function bundle(dir: string, commit: string, phone?: object) {
  const app = join(dir, "apps", "Infinitary.app");
  const resources = join(app, "Contents", "Resources");
  mkdirSync(join(resources, "app"), { recursive: true });
  writeFileSync(
    join(resources, "app", "package.json"),
    JSON.stringify({ name: "infinitary", version: VERSION }),
  );
  writeFileSync(
    join(resources, "self-map.json"),
    JSON.stringify({
      version: VERSION,
      commit,
      contents: [
        {
          id: "x",
          title: "A fork change",
          kind: "fix",
          landed: "2026-12-22",
        },
      ],
    }),
  );
  const record = join(dir, "phone-install.json");
  if (phone) writeFileSync(record, JSON.stringify(phone));
  return { app, record };
}

function run(env: ReturnType<typeof scratch>, app: string, record: string) {
  return spawnSync(
    "node",
    [
      SCRIPT,
      app,
      "--repo",
      env.repo,
      "--remote",
      "origin",
      "--fork",
      "o/r",
      "--forge",
      env.forge,
      "--phone-record",
      record,
    ],
    { encoding: "utf8", env: { ...process.env, STAND_IN_DIR: env.dir } },
  );
}

const posts = (dir: string) =>
  existsSync(join(dir, "posts.log"))
    ? readFileSync(join(dir, "posts.log"), "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
    : [];

describe("publishing a fork build's release", () => {
  it("pushes the build's commit as its tag, sends the release once, and does nothing the second time", () => {
    const env = scratch();
    const commit = sh(env.repo, "rev-parse", "HEAD");
    const { app, record } = bundle(env.dir, commit);

    const first = run(env, app, record);
    expect(first.status, first.stderr).toBe(0);
    expect(sh(env.bare, "rev-parse", `refs/tags/${TAG}^{commit}`)).toBe(commit);
    expect(posts(env.dir)).toHaveLength(1);
    expect(posts(env.dir)[0]).toMatchObject({ tag_name: TAG, target_commitish: commit });
    expect(posts(env.dir)[0].body).toContain("- A fork change (fix, 2026-12-22)");
    expect(posts(env.dir)[0].body).not.toContain("iPhone alpha");

    const second = run(env, app, record);
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toContain("already has the release");
    expect(posts(env.dir)).toHaveLength(1);
  });

  it("pushes from refs/hotfix when the commit exists only there, and refuses a commit nowhere", () => {
    const env = scratch();
    sh(env.repo, "checkout", "-q", "-b", "scratch-fix");
    writeFileSync(join(env.repo, "a.txt"), "hotfix\n");
    sh(env.repo, "commit", "-qam", "hotfix");
    const hotfix = sh(env.repo, "rev-parse", "HEAD");
    sh(env.repo, "update-ref", `refs/hotfix/fix-${VERSION}`, hotfix);
    sh(env.repo, "checkout", "-q", "main");
    sh(env.repo, "branch", "-D", "scratch-fix");
    const { app, record } = bundle(env.dir, hotfix);

    const done = run(env, app, record);
    expect(done.status, done.stderr).toBe(0);
    expect(done.stdout).toContain(`(from refs/hotfix/fix-${VERSION})`);
    expect(sh(env.bare, "rev-parse", `refs/tags/${TAG}^{commit}`)).toBe(hotfix);

    const other = scratch();
    const lost = bundle(other.dir, "1".repeat(40));
    const refused = run(other, lost.app, lost.record);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("is neither in");
    expect(posts(other.dir)).toEqual([]);
  });

  it("refuses, naming both commits, when the tag already names another commit", () => {
    const env = scratch();
    const commit = sh(env.repo, "rev-parse", "HEAD");
    writeFileSync(join(env.repo, "a.txt"), "two\n");
    sh(env.repo, "commit", "-qam", "later");
    const later = sh(env.repo, "rev-parse", "HEAD");
    sh(env.repo, "push", "origin", `${later}:refs/tags/${TAG}`);
    const { app, record } = bundle(env.dir, commit);

    const result = run(env, app, record);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(later);
    expect(result.stderr).toContain(commit);
    expect(posts(env.dir)).toEqual([]);
  });

  it("accepts an annotated tag that points at the build's commit", () => {
    const env = scratch();
    const commit = sh(env.repo, "rev-parse", "HEAD");
    sh(env.repo, "tag", "-a", TAG, "-m", "annotated");
    sh(env.repo, "push", "origin", `refs/tags/${TAG}`);
    const { app, record } = bundle(env.dir, commit);

    const result = run(env, app, record);
    expect(result.status, result.stderr).toBe(0);
    expect(posts(env.dir)).toHaveLength(1);
  });

  it("adds the iPhone alpha the phone job installed last only when its record exists and reads", () => {
    const withRecord = scratch();
    const commit = sh(withRecord.repo, "rev-parse", "HEAD");
    const a = bundle(withRecord.dir, commit, {
      version: "0.8.20-alpha.4+20261222.1500",
      commit,
      installedAt: "2026-12-22",
    });
    expect(run(withRecord, a.app, a.record).status).toBe(0);
    expect(posts(withRecord.dir)[0].body).toContain(
      `The iPhone alpha the phone job installed last is 0.8.20-alpha.4+20261222.1500, built from commit ${commit}, installed 2026-12-22.`,
    );

    const broken = scratch();
    const b = bundle(broken.dir, sh(broken.repo, "rev-parse", "HEAD"));
    writeFileSync(b.record, "{not json");
    expect(run(broken, b.app, b.record).status).toBe(0);
    expect(posts(broken.dir)[0].body).not.toContain("iPhone alpha");
  });
});
