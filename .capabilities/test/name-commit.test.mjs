// Intent: the captain's ask - "given a landed commit and the change it belongs to, writes that
// commit's name into the right .capabilities ledger entry, replaces stale "none yet" wording, and
// never touches another entry", and passes .capabilities/verify.sh. The placeholder wordings are
// copied from this ledger's history.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const LEDGER = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
let repo;
let landed;

const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", env }).trim();
const put = (path, text) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const read = (path) => readFileSync(join(repo, path), "utf8");
const commit = (path, subject) => {
  put(path, `${subject}\n`);
  git("add", path);
  git("commit", "-qm", subject);
  return git("rev-parse", "HEAD").slice(0, 9);
};
const entry = (commits) => `# Feature\n\n- Status: kept (compared)\n- Commits: ${commits}\n- Upstream change: none\n\n## What\n\nnone yet\n`;
const run = (...args) =>
  spawnSync(process.execPath, [join(repo, ".capabilities/name-commit.mjs"), ...args, "--main", "main"], {
    cwd: repo,
    encoding: "utf8",
    env,
  });
const status = () => git("status", "--porcelain", "--untracked-files=all");

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "name-commit-"));
  git("init", "-q", "-b", "main");
  // verify.sh matches nine-character names, which a repository this small would shorten to seven.
  git("config", "core.abbrev", "9");
  const base = commit("upstream.txt", "root");
  const full = git("rev-parse", "HEAD");
  mkdirSync(join(repo, ".capabilities"));
  cpSync(join(LEDGER, "name-commit.mjs"), join(repo, ".capabilities/name-commit.mjs"));
  put(".capabilities/verify.sh", readFileSync(join(LEDGER, "verify.sh"), "utf8").replace(/^BASE=\S+/m, `BASE=${base}`));
  put(".capabilities/upstream-sync.md", `Upstream commit: \`${full}\`\n`);
  put(".capabilities/README.md", "# Ledger\n");
  put("release-notes/changes/.keep", "");
  git("add", "-A");
  git("commit", "-qm", "ledger");
  landed = commit("src/a.ts", "feat(a): add a (#7)");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

const ledger = (files) => {
  for (const [name, commits] of Object.entries(files)) put(`.capabilities/${name}.md`, entry(commits));
  git("add", "-A");
  git("commit", "-qm", "entries");
};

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
