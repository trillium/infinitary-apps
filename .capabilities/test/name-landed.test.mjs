// Intent: the captain's ask - "Build a script for them", for the naming commits that each took a
// task, a review and a pull request: a push to main names "each landed commit whose edited ledger
// entry still reads none yet" and pushes the two-file naming commit, with "a pull request check that
// a feature change edits its entry".
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { entry, env, ledgerRepo } from "./fixture.mjs";

const NONE_YET = "none yet (named once it lands on the fork's main)";
let repo;
let git;
let put;
let land;
let remote;
let runner;

const at = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env }).trim();
const onMain = (...args) => at(remote, ...args);
const landedEntry = (name) => `${onMain("show", `main:.capabilities/${name}.md`)}\n`;
const script = (cwd, ...args) =>
  spawnSync(process.execPath, [".capabilities/name-landed.mjs", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...env, GITHUB_ACTIONS: "" },
  });
const nameLanded = () => script(runner, "--push", "origin", "main");
const toMain = () => git("push", "-q", "origin", "main");

// main lives in a bare repository: `repo` lands changes on it and `runner` is the job's own clone.
beforeEach(() => {
  ({ repo, git, put, land } = ledgerRepo());
  remote = mkdtempSync(join(tmpdir(), "ledger-main-"));
  runner = mkdtempSync(join(tmpdir(), "ledger-job-"));
  at(remote, "init", "-q", "--bare", "-b", "main");
  git("remote", "add", "origin", remote);
  toMain();
  at(runner, "clone", "-q", remote, ".");
  at(runner, "config", "core.abbrev", "9");
});
afterEach(() => {
  for (const folder of [repo, remote, runner]) rmSync(folder, { recursive: true, force: true });
});

test("pushes a two-file naming commit for a landed change, then finds nothing more to name", () => {
  const landed = land("feat(a): add a (#7)", { "src/a.ts": "a\n" }, { a: NONE_YET });
  toMain();

  const result = nameLanded();

  assert.equal(result.status, 0, result.stdout);
  assert.equal(landedEntry("a"), entry(`\`${landed}\``));
  assert.equal(onMain("rev-parse", "main^").slice(0, 9), landed);
  assert.deepEqual(onMain("diff", "--name-only", "main^", "main").split("\n"), [
    ".capabilities/a.md",
    `release-notes/changes/fork-capabilities-a-${landed}.json`,
  ]);
  const verify = spawnSync("sh", [".capabilities/verify.sh"], { cwd: runner, encoding: "utf8" });
  assert.equal(verify.status, 0, verify.stdout);

  const tip = onMain("rev-parse", "main");
  assert.equal(nameLanded().status, 0);
  assert.equal(onMain("rev-parse", "main"), tip);
});

test("names each of several changes landed at once in its own entry", () => {
  const first = land("feat(a): add a", { "src/a.ts": "a\n" }, { a: NONE_YET });
  // The second also edits the first one's entry, which still reads none yet when it lands.
  const second = land(
    "feat(b): add b",
    { "src/b.ts": "b\n", ".capabilities/a.md": `${entry(NONE_YET)}See b.\n` },
    { b: NONE_YET },
  );
  const third = land("fix(b): mend b", { "src/b.ts": "b2\n", ".capabilities/b.md": `${entry(NONE_YET)}Mended.\n` });
  toMain();

  const result = nameLanded();

  assert.equal(result.status, 0, result.stdout);
  assert.equal(landedEntry("a"), `${entry(`\`${first}\``)}See b.\n`);
  assert.equal(landedEntry("b"), `${entry(`\`${second}\` \`${third}\``)}Mended.\n`);
});

test("adds a later change to the one entry it edits, which no longer reads none yet", () => {
  const added = land("feat(a): add a", { "src/a.ts": "a\n" }, { a: "`aaaaaaaaa`" });
  toMain();

  assert.equal(nameLanded().status, 0);
  assert.equal(landedEntry("a"), entry(`\`aaaaaaaaa\` \`${added}\``));
});

test("names onto main's newest commit when another change lands during the push", () => {
  const landed = land("feat(a): add a", { "src/a.ts": "a\n" }, { a: NONE_YET });
  toMain();
  const late = land("feat(b): add b", { "src/b.ts": "b\n" }, { b: NONE_YET });
  // Git runs this just before the job's first push reaches main.
  const hook = join(runner, ".git/hooks/pre-push");
  writeFileSync(hook, `#!/bin/sh\nrm "$0"\nunset GIT_DIR\ngit -C '${repo}' push -q origin main\n`);
  chmodSync(hook, 0o755);

  const result = nameLanded();

  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /main moved before the push/);
  assert.equal(landedEntry("a"), entry(`\`${landed}\``));
  assert.equal(landedEntry("b"), entry(`\`${late}\``));
  assert.equal(onMain("rev-parse", "main~2").slice(0, 9), late);
});

test("fails over a landed change it cannot place, and still names the one beside it", () => {
  const unplaced = land("feat(x): add x", { "src/x.ts": "x\n" });
  const landed = land("feat(a): add a", { "src/a.ts": "a\n" }, { a: NONE_YET });
  toMain();

  const result = nameLanded();

  assert.equal(result.status, 1);
  assert.match(result.stdout, new RegExp(`${unplaced} landed and is not named: it edits no entry`));
  assert.equal(landedEntry("a"), entry(`\`${landed}\``));
});

test("leaves a change that edits two entries for a person, though an earlier change marked one of them", () => {
  const first = land("feat(a): add a", { "src/a.ts": "a\n" }, { a: NONE_YET });
  const second = land(
    "fix(c): mend c",
    { "src/c.ts": "c\n", ".capabilities/a.md": `${entry(NONE_YET)}See c.\n` },
    { c: "`ccccccccc`" },
  );
  toMain();

  const result = nameLanded();

  assert.equal(result.status, 1);
  assert.match(result.stdout, new RegExp(`${second} landed and is not named: it edits 2 entries and marks none`));
  assert.equal(landedEntry("a"), `${entry(`\`${first}\``)}See c.\n`);
});

test("says so when main refuses the push and did not move", () => {
  land("feat(a): add a", { "src/a.ts": "a\n" }, { a: NONE_YET });
  toMain();
  const hook = join(remote, "hooks/pre-receive");
  writeFileSync(hook, "#!/bin/sh\necho 'main takes no pushes' >&2\nexit 1\n");
  chmodSync(hook, 0o755);

  const result = nameLanded();

  assert.equal(result.status, 1);
  assert.match(result.stdout, /git push failed: .*main takes no pushes/s);
});

const checks = (files, entries) => {
  git("checkout", "-q", "-b", "work");
  land("change", files, entries);
  // Main moves on after the branch left it, editing an entry the branch never touched.
  git("checkout", "-q", "main");
  land("feat(z): add z", { "src/z.ts": "z\n" }, { z: NONE_YET });
  git("checkout", "-q", "work");
  const before = git("status", "--porcelain");
  const result = script(repo, "--check", "main");
  assert.equal(git("status", "--porcelain"), before);
  return result;
};

for (const [change, entries] of [
  ["adds an entry that reads none yet", { a: NONE_YET }],
  ["edits one entry and leaves its names", { a: "`aaaaaaaaa`" }],
  ["marks one of the entries it edits, after its names", { a: `\`aaaaaaaaa\`, ${NONE_YET}`, b: "`bbbbbbbbb`" }],
]) {
  test(`passes a change that ${change}`, () => {
    const result = checks({ "src/a.ts": "a\n" }, entries);
    assert.equal(result.status, 0, result.stdout);
    assert.match(result.stdout, /named in \.capabilities\/a\.md/);
  });
}

test("passes a change to the ledger or the release notes alone", () => {
  const result = checks({ "release-notes/changes/x.json": "{}\n" }, { a: "`aaaaaaaaa`", b: "`bbbbbbbbb`" });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /no entry is needed/);
});

for (const [change, entries, reason] of [
  ["edits no entry", {}, /it edits no entry/],
  ["edits two entries and marks neither", { a: "`aaaaaaaaa`", b: "`bbbbbbbbb`" }, /edits 2 entries and marks none of them none yet: a\.md, b\.md/],
  ["marks two entries", { a: NONE_YET, b: NONE_YET }, /marks 2 entries none yet: a\.md, b\.md/],
  ["waits by a title, which the landed commit may not carry", { a: "the commit titled feat(a): add a" }, /a\.md waits for its commit by a title/],
  ["ends its Commits line in words the script does not know", { a: "soon" }, /a\.md has wording this script does not know/],
]) {
  test(`refuses a change that ${change}, and says what to write`, () => {
    const result = checks({ "src/a.ts": "a\n" }, entries);
    assert.equal(result.status, 1);
    assert.match(result.stdout, reason);
    assert.ok(result.stdout.includes(`end that entry's Commits line with "${NONE_YET}"`));
  });
}
