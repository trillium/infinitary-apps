// Intent: merge-helper spec steps 1, 3, 4, 6 and 7 end to end, on a small repository shaped like the
// fork: a squash-landed sync point, a generated file, a catalog and one hand conflict.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const repo = mkdtempSync(join(tmpdir(), "merge-helper-e2e-"));
// The nightly merge runs in a linked worktree, so every run here does too.
const dir = `${repo}-linked`;
const sh = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const inRepo = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const put = (path, text) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const json = (o) => `${JSON.stringify(o, null, 2)}\n`;

const GEN = `import { readFileSync, writeFileSync } from "node:fs";
const c = JSON.parse(readFileSync("src/shared/i18n/messages/en/a.json", "utf8"));
writeFileSync("out/words.txt", Object.keys(c).sort().join("\\n") + "\\n");
`;

// The message half of scripts/refresh-english-only.ts, which reads the app's own modules a repository this small lacks:
// it lists the English ids the working tree has and the commit it is given lacks.
const REFRESH = `import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
const dir = "src/shared/i18n/messages/en";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const ours = readdirSync(dir).flatMap((f) => Object.keys(JSON.parse(readFileSync(dir + "/" + f, "utf8"))));
const theirs = git("ls-tree", "--name-only", process.argv[2] + ":" + dir).split("\\n").filter(Boolean)
  .flatMap((f) => Object.keys(JSON.parse(git("show", process.argv[2] + ":" + dir + "/" + f))));
mkdirSync(".capabilities/english-only", { recursive: true });
writeFileSync(".capabilities/english-only/messages.txt", ours.filter((id) => !theirs.includes(id)).sort().join("\\n") + "\\n");
`;

// The size check's scripts as the project has them, which rewrite its list of upstream's code files.
const SIZE_SCRIPTS = ["file-sizes.ts", "github-errors.ts", "upstream-files.ts", "refresh-upstream-files.ts"];
// And the ones that rewrite the upstream release the fork's phone builds are named after.
const RELEASE_SCRIPTS = ["upstream-release.ts", "refresh-upstream-release.ts"];
const RELEASE_RECORD = "ios/Infinitary/UpstreamRelease.xcconfig";
let upstreamTip;

before(() => {
  const sh = inRepo;
  sh("init", "-q", "-b", "upstream");
  put("README.md", "root\n");
  sh("add", "-A");
  sh("commit", "-qm", "root");
  const root = sh("rev-parse", "HEAD");
  put(".gitattributes", "out/words.txt linguist-generated\n");
  put("package.json", json({ scripts: { "generate:messages": "node scripts/gen.mjs", "generate:contract": "node scripts/gen.mjs" } }));
  put("scripts/gen.mjs", GEN);
  put("scripts/generate-phone-cards.ts", "");
  put("scripts/generate-phone-settings.ts", "");
  put("src/shared/i18n/messages/en/a.json", json({ keepBoth: "old", onlyBase: "base" }));
  put("src/shared/i18n/messages/en/b.json", json({ stillRead: "The fork's code reads this.", other: "o" }));
  put("out/words.txt", "keepBoth\nonlyBase\n");
  put("src/app.ts", "export const mode = 'base';\nexport const x = 1;\n");
  put("src/gone.ts", "export const gone = 1;\n");
  put("src/icon.bin", "base\0icon");
  sh("add", "-A");
  sh("commit", "-qm", "u0");
  const u0 = sh("rev-parse", "HEAD");
  sh("tag", "v0.8.20");
  put("src/shared/i18n/messages/en/a.json", json({ keepBoth: "upstream wording", onlyBase: "base", fromUpstream: "u" }));
  put("src/shared/i18n/messages/en/b.json", json({ other: "o" }));
  put("out/words.txt", "STALE UPSTREAM COPY\n");
  put("src/app.ts", "export const mode = 'upstream';\nexport const x = 1;\n");
  sh("rm", "-q", "src/gone.ts");
  put("src/icon.bin", "upstream\0icon");
  sh("commit", "-qam", "u1");
  upstreamTip = sh("rev-parse", "HEAD");
  // Upstream promotes an alpha to stable on its own commit, which then carries both tags.
  sh("tag", "v0.8.21-alpha.4");
  sh("tag", "v0.8.21");
  // The fork lands upstream's state as one squash, so git has no record of u0 in the fork's history.
  sh("checkout", "-q", "-b", "fork", root);
  sh("checkout", "-q", u0, "--", ".");
  sh("commit", "-qm", "squash of u0");
  put(".capabilities/upstream-sync.md", `Upstream commit: \`${u0}\`\n`);
  put(".capabilities/forklet.md", "- Present in the tree: `src/fork-only.ts`\n");
  // keepBoth stands for an id the list named before upstream gained it.
  put(".capabilities/english-only/messages.txt", "fromFork\nkeepBoth\n");
  put("scripts/refresh-english-only.ts", REFRESH);
  for (const script of [...SIZE_SCRIPTS, ...RELEASE_SCRIPTS]) put(`scripts/${script}`, readFileSync(join(HERE, "../../../scripts", script), "utf8"));
  put(RELEASE_RECORD, `// Upstream commit: ${u0}\nINF_UPSTREAM_RELEASE = 0.8.20\n`);
  put(".capabilities/upstream-code-files.txt", `# Upstream commit: ${u0}\nsrc/app.ts\nsrc/gone.ts\n`);
  put("src/fork-only.ts", "export const forkOnly = 1;\n");
  put("src/shared/i18n/messages/en/a.json", json({ keepBoth: "fork wording", onlyBase: "base", fromFork: "f" }));
  put("out/words.txt", "STALE FORK COPY\n");
  put("src/app.ts", "export const mode = 'fork';\nexport const x = 1;\nexport const forkLine = 2;\n");
  put("src/gone.ts", "export const gone = 1;\nexport const forkGone = 2;\n");
  put("src/icon.bin", "fork\0icon");
  sh("add", "-A");
  sh("commit", "-qm", "fork work");
  cpSync(join(HERE, ".."), join(repo, ".capabilities/merge"), { recursive: true, filter: (p) => p !== HERE });
  sh("add", "-A");
  sh("commit", "-qm", "add the helper");
  sh("worktree", "add", "-q", "--detach", dir, "fork");
});
after(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(repo, { recursive: true, force: true });
});

test("run records the carried commit, merges the catalog by key, regenerates, and lists the hand conflict", () => {
  const r = spawnSync("node", [".capabilities/merge/merge-helper.mjs", "run", "--upstream", "upstream", "--no-train"], { cwd: dir, encoding: "utf8" });
  assert.notEqual(r.stdout, "", r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(sh("log", "-1", "--format=%s", "HEAD").startsWith("chore: record upstream commit"), true);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "src/shared/i18n/messages/en/a.json"), "utf8")), {
    fromFork: "f",
    fromUpstream: "u",
    keepBoth: "upstream wording",
    onlyBase: "base",
  });
  assert.equal(readFileSync(join(dir, "out/words.txt"), "utf8"), "fromFork\nfromUpstream\nkeepBoth\nonlyBase\n");
  assert.equal(out.summary.catalogsMergedByKey, 1);
  // Upstream deleted a key from a catalog the fork never touched: git merges that cleanly, the helper puts the key back.
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "src/shared/i18n/messages/en/b.json"), "utf8")), {
    other: "o",
    stillRead: "The fork's code reads this.",
  });
  assert.deepEqual(out.summary.catalogKeysUpstreamDeletedAndKept, ["stillRead"]);
  // Step 3 rewrote the English-only list against upstream before the generators and staged it: keepBoth, which upstream
  // has, dropped off, and stillRead, which upstream deleted and the fork keeps, joined it.
  assert.equal(readFileSync(join(dir, ".capabilities/english-only/messages.txt"), "utf8"), "fromFork\nstillRead\n");
  assert.equal(sh("diff", "--name-only", "--", ".capabilities/english-only"), "");
  assert.match(sh("diff", "--cached", "--name-only"), /^\.capabilities\/english-only\/messages\.txt$/m);
  // Step 3 also rewrote the list of upstream's code files from the merge's upstream side and staged it: src/gone.ts,
  // which upstream deleted, left it, and the fork's own scripts never joined it.
  const upstreamList = readFileSync(join(dir, ".capabilities/upstream-code-files.txt"), "utf8");
  assert.match(upstreamList, new RegExp(`^# Upstream commit: ${upstreamTip}$`, "m"));
  assert.deepEqual(
    upstreamList.split("\n").filter((line) => line && !line.startsWith("#")),
    ["scripts/gen.mjs", "scripts/generate-phone-cards.ts", "scripts/generate-phone-settings.ts", "src/app.ts"],
  );
  assert.equal(sh("diff", "--name-only", "--", ".capabilities/upstream-code-files.txt"), "");
  assert.match(sh("diff", "--cached", "--name-only"), /^\.capabilities\/upstream-code-files\.txt$/m);
  // And it rewrote the release the phone builds are named after to the newest stable release the upstream side holds,
  // and staged it (docs/ios.md, "The release a fork phone build names").
  const release = readFileSync(join(dir, RELEASE_RECORD), "utf8");
  assert.match(release, new RegExp(`^// Upstream commit: ${upstreamTip}$`, "m"));
  assert.match(release, /^INF_UPSTREAM_RELEASE = 0\.8\.21$/m);
  assert.equal(sh("diff", "--name-only", "--", RELEASE_RECORD), "");
  assert.match(sh("diff", "--cached", "--name-only"), /^ios\/Infinitary\/UpstreamRelease\.xcconfig$/m);
  assert.equal(out.summary.generatedTakenFromUpstream, 1);
  // A file upstream deleted and the fork changed has no markers; it stays a conflict, never settled toward either side.
  assert.deepEqual(out.conflicts.map((c) => c.file), ["src/app.ts", "src/gone.ts", "src/icon.bin"]);
  assert.deepEqual(out.summary.handFilesRerereResolved, []);
  assert.match(out.conflicts[1].hunks[0].note, /no text hunks/);
  assert.deepEqual(out.conflicts[0].hunks, [
    { index: 0, startLine: 1, base: "export const mode = 'base';", fork: "export const mode = 'fork';", upstream: "export const mode = 'upstream';" },
  ]);
  assert.equal(r.status, 0, r.stderr);
});

test("finish names a fork line the resolution dropped and an anchor that is gone", () => {
  writeFileSync(join(dir, "src/app.ts"), "export const mode = 'upstream';\nexport const x = 1;\n");
  sh("rm", "-q", "-f", "src/fork-only.ts");
  sh("add", "src/app.ts");
  const r = spawnSync("node", [".capabilities/merge/merge-helper.mjs", "finish"], { cwd: dir, encoding: "utf8" });
  assert.notEqual(r.stdout, "", r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.summary.lostForkLines, [
    { file: "src/app.ts", kind: "lost", lines: ["export const mode = 'fork';", "export const forkLine = 2;"] },
    { file: "src/fork-only.ts", kind: "file-lost", lines: [] },
  ]);
  assert.deepEqual(out.summary.lostAnchors, [{ entry: "forklet.md", path: "src/fork-only.ts" }]);
  // `finish` never stages a binary conflict nobody resolved.
  assert.deepEqual(out.conflicts.map((c) => c.file), ["src/gone.ts", "src/icon.bin"]);
  assert.equal(r.status, 1);
});

test("a merge learned by rerere is resolved on the next run and listed, not left as a conflict", () => {
  writeFileSync(join(dir, "src/app.ts"), "export const mode = 'upstream';\nexport const x = 1;\nexport const forkLine = 2;\n");
  sh("add", "src/app.ts", "src/gone.ts", "src/icon.bin");
  sh("commit", "-qm", "the merge, resolved by hand");
  const learned = sh("rev-parse", "HEAD");
  sh("reset", "-q", "--hard", "HEAD^1");
  // An empty cache in this fixture, trained from the linked worktree; the cache lives in the shared git folder.
  const r = spawnSync("node", [".capabilities/merge/merge-helper.mjs", "run", "--upstream", "upstream", "--train", learned, "--train-limit", "0"], { cwd: dir, encoding: "utf8" });
  assert.notEqual(r.stdout, "", r.stderr);
  const out = JSON.parse(r.stdout);
  // A binary conflict has no markers and rerere never lists it, so it is not a replayed resolution either.
  assert.deepEqual(out.conflicts.map((c) => c.file), ["src/gone.ts", "src/icon.bin"]);
  assert.deepEqual(out.summary.handFilesRerereResolved.map((f) => f.file), ["src/app.ts"]);
  assert.equal(readFileSync(join(dir, "src/app.ts"), "utf8").includes("<<<<<<<"), false);
});

test("check on a merge commit that is checked out compares it with its own two parents", () => {
  writeFileSync(join(dir, "src/app.ts"), "export const mode = 'upstream';\nexport const x = 1;\n");
  sh("add", "-A");
  sh("commit", "-qm", "merge that dropped the fork's lines");
  const r = spawnSync("node", [".capabilities/merge/merge-helper.mjs", "check", "--result", "HEAD"], { cwd: dir, encoding: "utf8" });
  const lost = JSON.parse(r.stdout).summary.lostForkLines.find((f) => f.file === "src/app.ts");
  assert.deepEqual(lost?.lines, ["export const mode = 'fork';", "export const forkLine = 2;"]);
  assert.equal(r.status, 1);
});
