// Intent: the hunk router. A hunk is written by the script only when the plain 3-way rule and
// the local model both call it safe; the local model proposes the rest with the diff view, retried on a failed hard check; nothing it
// proposes is written into a file. The hunks are real ones from a past upstream merge of the fork, with the resolution that merge kept.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readHunks, replaceHunks } from "../lib/hunks.mjs";
import { localModel } from "../lib/local.mjs";
import { labelHunk, routeFiles } from "../lib/route.mjs";
import { trimContext, violations, writeByRule } from "../lib/threeway.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const real = JSON.parse(readFileSync(join(HERE, "fixtures/real-hunks.json"), "utf8"));
const pick = (file, hunk) => {
  const r = real.find((x) => x.file === file && x.hunk === hunk);
  return { file, hunk, fork: r.O, base: r.B, upstream: r.T, before: r.before, after: r.after, accepted: r.R };
};
const updateTs = pick("src/shared/update.ts", 0);
const accountRow = pick("src/renderer/src/settings/AccountRow.tsx", 0);
const routerTs = pick("src/core/routing/router.ts", 3);

/** A stand-in for the Ollama service: each chat call is answered by the next scripted reply, and every request is kept. */
function stubService(replies, { tags = ["qwen3-coder:30b"] } = {}) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    if (url.endsWith("/api/tags")) return Response.json({ models: tags.map((name) => ({ name })) });
    const body = JSON.parse(init.body);
    requests.push(body);
    const reply = typeof replies === "function" ? replies(body, requests.length - 1) : replies[Math.min(requests.length - 1, replies.length - 1)];
    return Response.json({ message: { content: reply } });
  };
  return { fetchImpl, requests };
}
const asked = (h) => (body) => (body.messages[0].content.startsWith("You review") ? "SAFE" : "```\n```");

test("the plain rule writes a real hunk with both sides' added lines and the structural lines they share", () => {
  assert.deepEqual(writeByRule(updateTs), updateTs.accepted);
});

test("the plain rule keeps a line a base line's deleting side removed out of the result", () => {
  assert.deepEqual(writeByRule(routerTs), ["      useWhenOnly,", "      useWhenUntil,"]);
});

test("a hunk is safe only when the model also says SAFE", async () => {
  const say = (word) => localModel({ fetchImpl: stubService([word]).fetchImpl });
  assert.equal((await labelHunk(updateTs, say("SAFE"))).label, "safe");
  assert.deepEqual((await labelHunk(updateTs, say("JUDGMENT"))).reasons, ["the local model said judgment"]);
  assert.match((await labelHunk(updateTs, say("It looks fine"))).reasons[0], /unreadable/);
  assert.match((await labelHunk(updateTs, null)).reasons[0], /not available/);
  const failing = localModel({ fetchImpl: async () => Response.json({}, { status: 500 }) });
  assert.match((await labelHunk(updateTs, failing)).reasons[0], /said error/);
});

test("a hunk the rules flag never reaches the model's yes", async () => {
  const stub = stubService(["SAFE"]);
  const labeled = await labelHunk(routerTs, localModel({ fetchImpl: stub.fetchImpl }));
  assert.equal(labeled.label, "judgment");
  assert.ok(labeled.reasons.length > 0);
  assert.equal(stub.requests.length, 0);
});

test("a proposal is retried naming the line it kept that upstream deleted, and the retry fixes it", async () => {
  const stub = stubService(["```\n      useWhenOnly,\n      useWhenUntil,\n      approvalOnly,\n```", "```\n      useWhenOnly,\n      useWhenUntil,\n```"]);
  const p = await localModel({ fetchImpl: stub.fetchImpl }).propose(routerTs);
  assert.deepEqual(p.lines, routerTs.accepted);
  assert.equal(p.tries, 2);
  assert.equal(p.passesChecks, true);
  const first = stub.requests[0].messages[1].content;
  assert.ok(first.includes("UPSTREAM'S CHANGE TO BASE:\n```diff\n-      approvalOnly,\n```"), "the prompt shows upstream's deletion as a diff");
  assert.ok(stub.requests[1].messages.at(-1).content.includes("must not appear: approvalOnly,"));
  assert.equal(stub.requests[0].options.temperature, 0);
});

test("a proposal that keeps failing is returned marked failing after two retries", async () => {
  const stub = stubService(["```\n      approvalOnly,\n```"]);
  const p = await localModel({ fetchImpl: stub.fetchImpl }).propose(routerTs);
  assert.equal(p.tries, 3);
  assert.equal(p.passesChecks, false);
  assert.deepEqual(Object.keys(p.failedChecks).sort(), ["droppedForkAdded", "keptUpstreamRemoved"]);
});

test("a proposal's repeated context lines are cut", () => {
  assert.deepEqual(trimContext(["a", "x", "y", "z"], ["q", "a"], ["z", "w"]), ["x", "y"]);
  assert.deepEqual(violations(["      approvalOnly,"], routerTs).keptUpstreamRemoved, ["approvalOnly,"]);
});

test("the model service being absent or lacking the model is named", async () => {
  const gone = localModel({ fetchImpl: async () => { throw new Error("connect ECONNREFUSED"); } });
  assert.match(await gone.available(), /not reachable/);
  assert.match(await localModel({ fetchImpl: stubService([], { tags: ["other"] }).fetchImpl }).available(), /has no qwen3-coder:30b/);
  assert.equal(await localModel({ fetchImpl: stubService([]).fetchImpl }).available(), null);
});

const conflict = (h) => ["<<<<<<< HEAD", ...h.fork, "||||||| base", ...h.base, "=======", ...h.upstream, ">>>>>>> upstream"];

test("replaceHunks writes the named hunks and leaves every other hunk's markers", () => {
  const text = ["top", ...conflict(updateTs), "mid", ...conflict(accountRow), "end"].join("\n");
  assert.deepEqual(readHunks(text).map((h) => h.index), [0, 1]);
  const next = replaceHunks(text, new Map([[0, ["written"]]]));
  assert.equal(next, ["top", "written", "mid", ...conflict(accountRow), "end"].join("\n"));
  assert.deepEqual(readHunks(next)[0].before, ["top", "written", "mid"]);
});

test("routeFiles writes the agreed hunk, keeps the other's markers, and lists a proposal for review without writing it", async () => {
  const root = mkdtempSync(join(tmpdir(), "route-"));
  try {
    const file = "mixed.ts";
    const original = ["top", ...conflict(updateTs), "mid", ...conflict(accountRow), "end"].join("\n");
    writeFileSync(join(root, file), original);
    const proposal = "```\n      oneAccount ? null : own.prefer,\n```";
    const stub = stubService((body) => (body.messages[0].content.startsWith("You review") ? (body.messages[1].content.includes("UPSTREAM:\n```\n  /**") ? "SAFE" : "JUDGMENT") : proposal));
    const model = localModel({ fetchImpl: stub.fetchImpl });

    const dry = await routeFiles({ root, files: [file], model, dryRun: true });
    assert.equal(readFileSync(join(root, file), "utf8"), original);
    assert.equal(dry.summary.written, 1);

    const r = await routeFiles({ root, files: [file], model });
    assert.equal(readFileSync(join(root, file), "utf8"), ["top", ...updateTs.accepted, "mid", ...conflict(accountRow), "end"].join("\n"));
    assert.deepEqual(r.written, [{ file, hunk: 0 }]);
    assert.deepEqual(r.resolvedFiles, []);
    assert.deepEqual(r.workList.map((w) => [w.hunk, w.reasons]), [[1, ["the local model said judgment"]]]);
    // Every hunk is on the review list: the one the script wrote and the one the model proposed.
    assert.deepEqual(r.reviewList.map((x) => [x.hunk, x.by]), [[0, "script"], [1, "local model"]]);
    assert.deepEqual(r.reviewList[1].lines, ["      oneAccount ? null : own.prefer,"]);
    assert.equal(r.reviewList[1].passesChecks, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("with no model nothing is written and every hunk is listed with why", async () => {
  const root = mkdtempSync(join(tmpdir(), "route-"));
  try {
    const text = conflict(updateTs).join("\n");
    writeFileSync(join(root, "a.ts"), text);
    const r = await routeFiles({ root, files: ["a.ts"], model: null, modelNote: "the local model service is not reachable: x" });
    assert.equal(readFileSync(join(root, "a.ts"), "utf8"), text);
    assert.equal(r.summary.written, 0);
    assert.equal(r.workList.length, 1);
    assert.deepEqual(r.reviewList, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an indentation-only edit by one side is carried unless the other side added lines or edited it too", () => {
  const base = ["- run: a"];
  assert.deepEqual(writeByRule({ base, fork: ["- run: a"], upstream: ["  - run: a"] }), ["  - run: a"]);
  assert.equal(writeByRule({ base, fork: ["- run: a", "- run: c"], upstream: ["  - run: a"] }), null);
  assert.equal(writeByRule({ base, fork: ["    - run: a"], upstream: ["  - run: a"] }), null);
});

test("a CRLF file's markers parse into the three sides", () => {
  const text = ["<<<<<<< HEAD", "f", "||||||| b", "b", "=======", "u", ">>>>>>> up", ""].join("\r\n");
  const [h] = readHunks(text);
  assert.deepEqual([h.fork, h.base, h.upstream], [["f\r"], ["b\r"], ["u\r"]]);
});

test("a proposal's own brace is kept when the context ends with the same line", () => {
  const h = { fork: ["  }", "  forkLine();"], base: ["  }"], upstream: ["  }", "  upLine();"] };
  assert.deepEqual(trimContext(["  }", "  forkLine();", "  upLine();"], ["    }"], ["}"], h), ["  }", "  forkLine();", "  upLine();"]);
});

test("after one failed call the model is not called again and the run names why", async () => {
  let calls = 0;
  const model = localModel({ fetchImpl: async () => { calls++; throw new Error("timed out"); } });
  assert.equal((await model.label(updateTs, [])).answer, "error");
  assert.equal((await model.propose(routerTs)).passesChecks, false);
  assert.equal(calls, 1);
  assert.match(model.failure, /stopped answering: timed out/);
});

test("labeling and proposing ask for the same context size", async () => {
  const stub = stubService(["SAFE"]);
  const model = localModel({ fetchImpl: stub.fetchImpl });
  await model.label(updateTs, []);
  await model.propose(routerTs);
  const sizes = new Set(stub.requests.map((r) => r.options.num_ctx));
  assert.equal(sizes.size, 1);
  assert.equal(typeof [...sizes][0], "number");
});
