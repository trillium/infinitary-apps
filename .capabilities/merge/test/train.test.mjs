// Intent: merge-helper spec step 2, training rerere "from past upstream merge commits on the
// fork". The record merge the helper makes each night changes no file and must not be learned.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { makeGit } from "../lib/git.mjs";
import { trainingCommits } from "../lib/train.mjs";

const dir = mkdtempSync(join(tmpdir(), "merge-helper-train-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const env = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const sh = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } }).trim();
const edit = (name, text, message) => {
  writeFileSync(join(dir, name), text);
  sh("add", "-A");
  sh("commit", "-qm", message);
  return sh("rev-parse", "HEAD");
};

test("an upstream merge into the fork is trained on, the record merge and an upstream batch merge are not", () => {
  sh("init", "-q", "-b", "upstream");
  const root = edit("a.txt", "root\n", "root");
  const u0 = edit("a.txt", "u0\n", "u0");
  sh("checkout", "-q", "-b", "side", root);
  const s1 = edit("b.txt", "side\n", "side");
  sh("checkout", "-q", "upstream");
  sh("merge", "-q", "--no-ff", "-m", "upstream batch merge", s1);
  const u1 = sh("rev-parse", "HEAD");
  sh("checkout", "-q", "-b", "fork", root);
  edit("c.txt", "fork\n", "fork work");
  sh("merge", "-q", "-s", "ours", "-m", "record u0", u0);
  const record = sh("rev-parse", "HEAD");
  sh("merge", "-q", "--no-edit", u1);
  const real = sh("rev-parse", "HEAD");
  const found = trainingCommits({ git: makeGit(dir), listed: [], upstream: "upstream" });
  assert.deepEqual(found, [real]);
  assert.notEqual(record, real);
});
