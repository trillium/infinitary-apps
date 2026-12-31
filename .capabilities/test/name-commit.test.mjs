// Intent: the captain's ask - "given a landed commit and the change it belongs to, writes that
// commit's name into the right .capabilities ledger entry, replaces stale "none yet" wording, and
// never touches another entry", and passes .capabilities/verify.sh. The placeholder wordings are
// copied from this ledger's history.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { entry, env, ledgerRepo } from "./fixture.mjs";

let repo;
let git;
let read;
let land;
let landed;

const commit = (path, subject) => land(subject, { [path]: `${subject}\n` });
const run = (...args) =>
  spawnSync(process.execPath, [join(repo, ".capabilities/name-commit.mjs"), ...args, "--main", "main"], {
    cwd: repo,
    encoding: "utf8",
    env,
  });
const status = () => git("status", "--porcelain", "--untracked-files=all");

beforeEach(() => {
  ({ repo, git, read, land } = ledgerRepo());
  landed = commit("src/a.ts", "feat(a): add a (#7)");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

const ledger = (entries) => land("entries", {}, entries);

test("gives the release note of an entry named fork_… an id the release-notes check takes", () => {
  ledger({ fork_a: "none yet (named once it lands on the fork's main)" });

  const result = run(landed, "fork_a");

  assert.equal(result.status, 0, result.stderr);
  const note = `release-notes/changes/fork-capabilities-fork-a-${landed}.json`;
  const { id } = JSON.parse(read(note)).exclusions[0];
  assert.equal(id, `fork-capabilities-fork-a-${landed}`);
  assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test("names the commit over a placeholder, leaves other entries alone and satisfies verify.sh", () => {
  ledger({ a: "none yet (named once it lands on the fork's main)", b: "none yet; the squash commit is named here once it lands" });
  const other = read(".capabilities/b.md");

  const result = run(landed, "a");

  assert.equal(result.status, 0, result.stderr);
  assert.equal(read(".capabilities/a.md"), entry(`\`${landed}\``));
  assert.equal(read(".capabilities/b.md"), other);
  const note = `release-notes/changes/fork-capabilities-a-${landed}.json`;
  assert.equal(status(), `M .capabilities/a.md\n?? ${note}`);
  assert.equal(JSON.parse(read(note)).exclusions[0].id, `fork-capabilities-a-${landed}`);
  const verify = spawnSync("sh", [".capabilities/verify.sh"], { cwd: repo, encoding: "utf8" });
  assert.equal(verify.status, 0, verify.stdout);
});

for (const [wording, after] of [
  ["none yet; the commit that lands this change is named here once it lands", ""],
  ["named by the docs commit that follows the landing", ""],
  ["this change", ""],
  ["`aaaaaaaaa`; the fix that makes it report only what the target answers is named here once it lands", "`aaaaaaaaa` "],
  ["`aaaaaaaaa` `bbbbbbbbb`", "`aaaaaaaaa` `bbbbbbbbb` "],
  ["`aaaaaaaaa`, and the commit titled feat(a): add a", "`aaaaaaaaa` "],
  ["the commit titled feat(a): add a", ""],
]) {
  test(`replaces or extends: ${wording}`, () => {
    ledger({ a: wording });
    const result = run(landed, "a.md");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(read(".capabilities/a.md"), entry(`${after}\`${landed}\``));
  });
}

test("keeps the other title of a pair still waiting to land", () => {
  ledger({ a: "the commits titled feat(a): add a and fix(a): mend a" });
  assert.equal(run(landed, "a").status, 0);
  assert.equal(read(".capabilities/a.md"), entry(`\`${landed}\`, and the commit titled fix(a): mend a`));
});

test("a second run changes nothing", () => {
  ledger({ a: "none yet; the squash commit is named here once it lands" });
  run(landed, "a");
  const first = read(".capabilities/a.md");
  const again = run(landed, "a");
  assert.equal(again.status, 0, again.stderr);
  assert.equal(read(".capabilities/a.md"), first);
});

const refuses = (args, reason) => {
  const before = status();
  const result = run(...args);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, reason);
  assert.equal(status(), before);
};

test("refuses a commit another entry names", () => {
  ledger({ a: "none yet", b: `\`${landed}\`` });
  refuses([landed, "a"], /already named in b\.md/);
});

test("refuses a commit that has not landed", () => {
  ledger({ a: "none yet" });
  git("checkout", "-q", "-b", "work");
  refuses([commit("src/w.ts", "feat(w): unlanded"), "a"], /has not landed on main/);
});

test("refuses a commit that only edits the ledger or release notes", () => {
  ledger({ a: "none yet" });
  refuses([commit("release-notes/changes/x.json", "docs: note"), "a"], /needs no entry/);
});

test("refuses upstream's own history", () => {
  ledger({ a: "none yet" });
  refuses([git("rev-list", "--max-parents=0", "HEAD"), "a"], /upstream's history/);
});

test("refuses wording it does not know, a title for another commit and a name that is no entry", () => {
  ledger({ a: "none (a commit that edits only this folder needs no entry)", b: "the commit titled feat(b): add b" });
  refuses([landed, "a"], /does not know/);
  refuses([landed, "b"], /waits for "feat\(b\): add b"/);
  refuses([landed, "README"], /no entry README\.md/);
  refuses([landed, "../a"], /no entry/);
  assert.equal(existsSync(join(repo, `release-notes/changes/fork-capabilities-a-${landed}.json`)), false);
});
