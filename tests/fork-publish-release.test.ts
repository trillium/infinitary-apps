import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gatesAt, home } from "./helpers/fork_projectStagesHome.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Intent: the captain's ask for FORK-1337's publish-release part - a running fork build with
// no release gets its release sent, once, through the
// forge tools, which makes the tag at its own commit; a tag that names other code is refused.

const SCRIPT = join(import.meta.dirname, "..", "scripts", "fork-publish-release.mjs");
const VERSION = "0.8.20+20261222.1433";
const TAG = `v${VERSION}`;

/**
 * Stands in for `infinitary-forge-axi`, printing the shapes GitHub gave the fork's real reads
 * (a status line, then the body's fields; an annotated tag's own sha before its object's).
 * Tags and commits come from the scratch bare remote itself. Like GitHub, a create-release
 * request makes the tag at target_commitish when the remote holds that commit, and answers 422
 * when it does not; STAND_IN_RACE makes another run win the release first, and STAND_IN_KEPT
 * answers a write the app holds for the captain's click, which carries an ask id and no status.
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
const addRelease = (tag) => fs.writeFileSync(dir + "/releases.json", JSON.stringify([...releases(), tag]));
let m;
if (verb === "read" && (m = /\\/releases\\/tags\\/(.+)$/.exec(path))) {
  releases().includes(m[1]) ? out(200, "  tag_name: " + m[1]) : out(404, "  message: Not Found");
} else if (verb === "read" && (m = /\\/git\\/ref\\/tags\\/(.+)$/.exec(path))) {
  try {
    const sha = git("rev-parse", "refs/tags/" + m[1]);
    out(200, "  ref: refs/tags/" + m[1] + "\\n  object:\\n    sha: " + sha + "\\n    type: " + git("cat-file", "-t", sha));
  } catch { out(404, "  message: Not Found"); }
} else if (verb === "read" && (m = /\\/git\\/tags\\/(.+)$/.exec(path))) {
  out(200, "  node_id: x\\n  sha: " + m[1] + "\\n  tag: t\\n  object:\\n    sha: " + git("rev-parse", m[1] + "^{commit}") + "\\n    type: commit");
} else if (verb === "read" && (m = /\\/commits\\/(.+)$/.exec(path))) {
  try { git("cat-file", "-e", m[1] + "^{commit}"); out(200, "  sha: " + m[1]); } catch { out(422, "  message: No commit found for SHA"); }
} else if (verb === "write" && /\\/releases$/.test(path) && opt("--method") === "POST") {
  if (process.env.STAND_IN_KEPT) { console.log("ask_id: ask-9\\nkept: true\\nnote: waiting for the captain's click"); process.exit(0); }
  const request = JSON.parse(opt("--body"));
  if (process.env.STAND_IN_RACE) { addRelease(request.tag_name); out(422, "  message: Validation Failed"); process.exit(0); }
  try { git("cat-file", "-e", request.target_commitish + "^{commit}"); } catch { out(422, "  message: target_commitish is invalid"); process.exit(0); }
  git("update-ref", "refs/tags/" + request.tag_name, request.target_commitish);
  fs.appendFileSync(dir + "/posts.log", JSON.stringify(request) + "\\n");
  addRelease(request.tag_name);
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
  // The app's git endpoint refuses every crewmate push to refs/tags/ (docs/forge.md).
  const hook = join(bare, "hooks", "pre-receive");
  writeFileSync(
    hook,
    '#!/bin/sh\nwhile read old new ref; do case "$ref" in refs/tags/*) echo "tags are refused" >&2; exit 1;; esac; done\n',
  );
  chmodSync(hook, 0o755);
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

function run(
  env: ReturnType<typeof scratch>,
  app: string,
  record: string,
  extraEnv: Record<string, string> = {},
  db = "/nonexistent/firstmate.db",
) {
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
      "--db",
      db,
    ],
    { encoding: "utf8", env: { ...process.env, STAND_IN_DIR: env.dir, ...extraEnv } },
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
  it("has the release request make the tag at the build's commit, sends it once, and does nothing the second time", () => {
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

  it("names the stage the home's project map holds in the release's title, and none when the home cannot be read, FORK-1860", () => {
    const env = scratch();
    const { app, record } = bundle(env.dir, sh(env.repo, "rev-parse", "HEAD"));
    const unreadable = run(env, app, record);
    expect(unreadable.status, unreadable.stderr).toBe(0);
    expect(posts(env.dir)[0].name).toBe(`Infinitary fork ${VERSION}`);

    const staged = scratch();
    const built = bundle(staged.dir, sh(staged.repo, "rev-parse", "HEAD"));
    const done = run(staged, built.app, built.record, {}, home(gatesAt("alpha-1")));
    expect(done.status, done.stderr).toBe(0);
    expect(posts(staged.dir)[0].name).toBe(`Infinitary fork ${VERSION} (Alpha 1)`);
  });

  it("pushes a commit the fork lacks as a branch first, so the release makes the tag; refuses a commit nowhere", () => {
    const env = scratch();
    sh(env.repo, "checkout", "-q", "-b", "hotfix-work");
    writeFileSync(join(env.repo, "a.txt"), "hotfix\n");
    sh(env.repo, "commit", "-qam", "hotfix");
    const hotfix = sh(env.repo, "rev-parse", "HEAD");
    const { app, record } = bundle(env.dir, hotfix);

    const done = run(env, app, record);
    expect(done.status, done.stderr).toBe(0);
    expect(sh(env.bare, "rev-parse", `refs/heads/release-build/${VERSION}`)).toBe(hotfix);
    expect(sh(env.bare, "rev-parse", `refs/tags/${TAG}^{commit}`)).toBe(hotfix);

    const other = scratch();
    const lost = bundle(other.dir, "1".repeat(40));
    const refused = run(other, lost.app, lost.record);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("neither o/r nor the checkout");
    expect(posts(other.dir)).toEqual([]);
  });

  it("refuses, naming both commits, when the tag already names another commit", () => {
    const env = scratch();
    const commit = sh(env.repo, "rev-parse", "HEAD");
    writeFileSync(join(env.repo, "a.txt"), "two\n");
    sh(env.repo, "commit", "-qam", "later");
    const later = sh(env.repo, "rev-parse", "HEAD");
    sh(env.repo, "push", "origin", "main");
    sh(env.bare, "update-ref", `refs/tags/${TAG}`, later);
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
    sh(
      env.bare,
      "-c",
      "user.name=T",
      "-c",
      "user.email=t@example.com",
      "tag",
      "-a",
      TAG,
      commit,
      "-m",
      "annotated",
    );
    const { app, record } = bundle(env.dir, commit);

    const result = run(env, app, record);
    expect(result.status, result.stderr).toBe(0);
    expect(posts(env.dir)).toHaveLength(1);
  });

  it("reports a write the app holds with its words, and a release a concurrent run made first as present", () => {
    const kept = scratch();
    const k = bundle(kept.dir, sh(kept.repo, "rev-parse", "HEAD"));
    const held = run(kept, k.app, k.record, { STAND_IN_KEPT: "1" });
    expect(held.status).toBe(1);
    expect(held.stderr).toContain("ask_id: ask-9");

    const raced = scratch();
    const r = bundle(raced.dir, sh(raced.repo, "rev-parse", "HEAD"));
    const result = run(raced, r.app, r.record, { STAND_IN_RACE: "1" });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("already has the release");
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
