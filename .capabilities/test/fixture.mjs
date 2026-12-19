// A small repository holding the real ledger scripts and verify.sh, for the ledger's tests.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LEDGER = join(dirname(fileURLToPath(import.meta.url)), "..");
export const env = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};

export const entry = (commits) =>
  `# Feature\n\n- Status: kept (compared)\n- Commits: ${commits}\n- Upstream change: none\n\n## What\n\nnone yet\n`;

export function ledgerRepo() {
  const repo = mkdtempSync(join(tmpdir(), "ledger-"));
  const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", env }).trim();
  const put = (path, text) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const read = (path) => readFileSync(join(repo, path), "utf8");
  /** Commits these files, a ledger entry given as its Commits wording, and returns the commit's nine characters. */
  const land = (subject, files, entries = {}) => {
    for (const [path, text] of Object.entries(files)) put(path, text);
    for (const [name, commits] of Object.entries(entries)) put(`.capabilities/${name}.md`, entry(commits));
    git("add", "-A");
    git("commit", "-qm", subject);
    return git("rev-parse", "HEAD").slice(0, 9);
  };

  git("init", "-q", "-b", "main");
  // verify.sh matches nine-character names, which a repository this small would shorten to seven.
  git("config", "core.abbrev", "9");
  const base = land("root", { "upstream.txt": "root\n" });
  mkdirSync(join(repo, ".capabilities"));
  for (const script of ["ledger.mjs", "name-commit.mjs", "name-landed.mjs", "contents.mjs"])
    cpSync(join(LEDGER, script), join(repo, ".capabilities", script));
  land("ledger", {
    ".capabilities/verify.sh": readFileSync(join(LEDGER, "verify.sh"), "utf8").replace(/^BASE=\S+/m, `BASE=${base}`),
    ".capabilities/upstream-sync.md": `Upstream commit: \`${git("rev-parse", "HEAD")}\`\n`,
    ".capabilities/README.md": "# Ledger\n",
    "release-notes/changes/.keep": "",
  });
  return { repo, git, put, read, land };
}
