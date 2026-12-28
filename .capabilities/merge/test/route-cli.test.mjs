// Intent: `merge-helper.mjs route` on a real merge in progress. The hunk both labelers call safe is written into the file; the one the
// local model calls judgment keeps its markers and appears on the work list with a proposal, which is on the review list and not in the file.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const HERE = dirname(fileURLToPath(import.meta.url));
const HELPER = join(HERE, "../merge-helper.mjs");
const repo = mkdtempSync(join(tmpdir(), "route-cli-"));
const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", env }).trim();
const put = (path, text) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const route = (...args) => promisify(execFile)("node", [HELPER, "route", ...args], { cwd: repo, encoding: "utf8", env });

const SAFE_BASE = "const a = 1;\nconst z = 9;\n";
const JUDGE_BASE = "const items = [\n  own.prefer,\n];\n";
let server;
let origin;
const chats = [];

before(async () => {
  git("init", "-q", "-b", "main");
  put("src/safe.ts", SAFE_BASE);
  put("src/judge.ts", JUDGE_BASE);
  git("add", "-A");
  git("commit", "-qm", "base");
  git("checkout", "-q", "-b", "upstream");
  put("src/safe.ts", "const a = 1;\nconst fromUpstream = 2;\nconst z = 9;\n");
  put("src/judge.ts", "const items = [\n  oneAccount ? null : own.prefer,\n];\n");
  git("commit", "-qam", "upstream");
  git("checkout", "-q", "main");
  put("src/safe.ts", "const a = 1;\nconst fromFork = 3;\nconst z = 9;\n");
  put("src/judge.ts", "const items = [\n  own.prefer,\n  ...forkItems,\n];\n");
  git("commit", "-qam", "fork");
  try {
    git("-c", "merge.conflictStyle=diff3", "merge", "--no-commit", "--no-ff", "upstream");
  } catch {
    // the merge stops on its two conflicts
  }
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "qwen3-coder:30b" }] }));
      const msgs = JSON.parse(body).messages;
      chats.push(msgs);
      const labeling = msgs[0].content.startsWith("You review");
      const content = labeling ? (msgs[1].content.includes("judge.ts") ? "JUDGMENT" : "SAFE") : "```\n  oneAccount ? null : own.prefer,\n  ...forkItems,\n```";
      res.end(JSON.stringify({ message: { content } }));
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server?.close();
  rmSync(repo, { recursive: true, force: true });
});

test("with the model service unreachable nothing is written and every hunk is on the work list", async () => {
  const before = readFileSync(join(repo, "src/safe.ts"), "utf8");
  const { stdout } = await route("--ollama", "http://127.0.0.1:9");
  const out = JSON.parse(stdout);
  assert.equal(readFileSync(join(repo, "src/safe.ts"), "utf8"), before);
  assert.match(out.modelNote, /not reachable/);
  assert.deepEqual(out.workList.map((w) => w.file).sort(), ["src/judge.ts", "src/safe.ts"]);
  assert.deepEqual(out.written, []);
});

test("route writes the agreed hunk and lists the other with its proposal, which stays out of the file", async () => {
  const { stdout } = await route("--ollama", origin);
  const out = JSON.parse(stdout);
  assert.equal(readFileSync(join(repo, "src/safe.ts"), "utf8"), "const a = 1;\nconst fromFork = 3;\nconst fromUpstream = 2;\nconst z = 9;\n");
  assert.deepEqual(out.resolvedFiles, ["src/safe.ts"]);
  assert.equal(readFileSync(join(repo, "src/judge.ts"), "utf8").includes("<<<<<<<"), true);
  assert.deepEqual(out.workList.map((w) => [w.file, w.reasons]), [["src/judge.ts", ["the local model said judgment"]]]);
  assert.deepEqual(out.reviewList.map((r) => [r.file, r.by]), [["src/judge.ts", "local model"], ["src/safe.ts", "script"]]);
  assert.equal(out.reviewList[0].passesChecks, true);
  assert.equal(readFileSync(join(repo, "src/judge.ts"), "utf8").includes("oneAccount ? null : own.prefer,\n  ...forkItems,\n];"), false);
});
