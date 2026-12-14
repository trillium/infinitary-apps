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
const dir = mkdtempSync(join(tmpdir(), "merge-helper-e2e-"));
const sh = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();
const put = (path, text) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const json = (o) => `${JSON.stringify(o, null, 2)}\n`;

const GEN = `import { readFileSync, writeFileSync } from "node:fs";
const c = JSON.parse(readFileSync("src/shared/i18n/messages/en/a.json", "utf8"));
writeFileSync("out/words.txt", Object.keys(c).sort().join("\\n") + "\\n");
`;

before(() => {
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
  sh("add", "-A");
  sh("commit", "-qm", "u0");
  const u0 = sh("rev-parse", "HEAD");
  put("src/shared/i18n/messages/en/a.json", json({ keepBoth: "upstream wording", onlyBase: "base", fromUpstream: "u" }));
  put("src/shared/i18n/messages/en/b.json", json({ other: "o" }));
  put("out/words.txt", "STALE UPSTREAM COPY\n");
  put("src/app.ts", "export const mode = 'upstream';\nexport const x = 1;\n");
  sh("commit", "-qam", "u1");
  // The fork lands upstream's state as one squash, so git has no record of u0 in the fork's history.
  sh("checkout", "-q", "-b", "fork", root);
  sh("checkout", "-q", u0, "--", ".");
  sh("commit", "-qm", "squash of u0");
  put(".capabilities/upstream-sync.md", `Upstream commit: \`${u0}\`\n`);
  put(".capabilities/forklet.md", "- Present in the tree: `src/fork-only.ts`\n");
  put("src/fork-only.ts", "export const forkOnly = 1;\n");
  put("src/shared/i18n/messages/en/a.json", json({ keepBoth: "fork wording", onlyBase: "base", fromFork: "f" }));
  put("out/words.txt", "STALE FORK COPY\n");
  put("src/app.ts", "export const mode = 'fork';\nexport const x = 1;\nexport const forkLine = 2;\n");
  sh("add", "-A");
  sh("commit", "-qm", "fork work");
  cpSync(join(HERE, ".."), join(dir, ".capabilities/merge"), { recursive: true, filter: (p) => p !== HERE });
});
after(() => rmSync(dir, { recursive: true, force: true }));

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
  assert.equal(out.summary.generatedTakenFromUpstream, 1);
  assert.deepEqual(out.conflicts.map((c) => c.file), ["src/app.ts"]);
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
  assert.equal(r.status, 1);
});
