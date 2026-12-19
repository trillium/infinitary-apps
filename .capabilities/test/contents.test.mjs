// Intent: the fork owner's ask that each build carry a short plain-words list of the features that
// landed in it, so a person can tell which features a given build has.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { env, ledgerRepo } from "./fixture.mjs";

const NONE_YET = "none yet (named once it lands on the fork's main)";
let repo;
let git;
let put;
let land;

beforeEach(() => {
  ({ repo, git, put, land } = ledgerRepo());
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

const run = (cwd = repo) =>
  spawnSync(process.execPath, [".capabilities/contents.mjs"], { cwd, encoding: "utf8", env });
const titles = () => {
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).map(({ title }) => title);
};
const note = (id, title, kind = "feature") => ({
  [`release-notes/changes/${id}.json`]: JSON.stringify({
    entries: [{ id, kind, area: "cards", title }],
    exclusions: [],
  }),
});
/** Commits dated `day`, so the list has days to show. */
const on = (day) => {
  env.GIT_AUTHOR_DATE = `${day}T12:00:00Z`;
  env.GIT_COMMITTER_DATE = `${day}T12:00:00Z`;
};

test("lists the fork's own changes, newest first, with the kind and the day each landed", () => {
  on("2026-12-10");
  const snooze = land("feat(cards): snooze (#4)", note("snooze", "Snooze a card until later"), { snooze: NONE_YET });
  land("docs(fork): name the landed snooze", {}, { snooze: `\`${snooze}\`` });
  on("2026-12-17");
  land("fix(cards): ring", note("ring", "The whole focus ring shows", "fix"), { ring: NONE_YET });

  const result = run();

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [
    { id: "ring", title: "The whole focus ring shows", kind: "fix", landed: "2026-12-17" },
    { id: "snooze", title: "Snooze a card until later", kind: "feature", landed: "2026-12-10" },
  ]);
});

test("leaves out what upstream brought, what upstream replaced and what was taken out again", () => {
  on("2026-12-10");
  land("feat: kept", note("kept", "A kept feature"), { kept: NONE_YET });
  // Upstream's own commits come in behind a merge and carry no name in the ledger.
  git("checkout", "-qb", "upstream", "HEAD~2");
  land("feat: theirs", note("theirs", "Upstream's feature"));
  git("checkout", "-q", "main");
  git("merge", "-q", "--no-ff", "-m", "merge upstream", "upstream");
  // The commit that lands a whole catch-up moves the recorded upstream commit.
  land("chore: catch up", { ...note("squashed", "Upstream's squashed feature"), ".capabilities/upstream-sync.md": "Upstream commit: `x`\n" });
  const fixups = land("fix: after the catch-up", note("fixup", "A catch-up's fix"));
  const replaced = land("feat: replaced", note("replaced", "A feature upstream now has"));
  put(".capabilities/upstream-catch-up-fixups.md", `# Fixups\n\n- Status: kept\n- Commits: \`${fixups}\`\n`);
  put(".capabilities/replaced.md", `# Replaced\n\n- Status: superseded by upstream 0.8.18\n- Commits: \`${replaced}\`\n`);
  git("add", "-A");
  git("commit", "-qm", "docs(fork): name them");
  land("feat: short-lived", note("short-lived", "A feature taken out"));
  git("rm", "-q", "release-notes/changes/short-lived.json");
  git("commit", "-qm", "revert: short-lived");

  assert.deepEqual(titles(), ["A kept feature"]);
});

test("keeps a change's first day and lists it once when its note is rewritten", () => {
  on("2026-12-10");
  land("feat: pin", note("pin", "Pin a card"), { pin: NONE_YET });
  on("2026-12-18");
  land("docs: reword", note("pin", "Pin a card to the top"));

  assert.deepEqual(JSON.parse(run().stdout), [
    { id: "pin", title: "Pin a card to the top", kind: "feature", landed: "2026-12-10" },
  ]);
});

test("lists nothing, and says why, in a clone that does not reach back to where the fork began", () => {
  land("feat: kept", note("kept", "A kept feature"), { kept: NONE_YET });
  const shallow = mkdtempSync(join(tmpdir(), "ledger-shallow-"));
  execFileSync("git", ["clone", "-q", "--depth", "1", `file://${repo}`, shallow], { env });

  const result = run(shallow);
  rmSync(shallow, { recursive: true, force: true });

  assert.equal(result.status, 0);
  assert.equal(result.stdout, "null\n");
  assert.match(result.stderr, /does not reach/);
});
