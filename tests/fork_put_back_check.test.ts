import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkScripts } from "../scripts/check-changed.ts";
import {
  countsAsLine,
  diffLines,
  PUT_BACK_FILE,
  putBackLines,
  putBackProblems,
  readPutBacks,
  readRecord,
} from "../scripts/fork_put_back_check.ts";
import { scratchDir } from "./helpers/scratchDirs.ts";

/**
 * The put-back check (scripts/fork_put_back_check.ts). The captain's words on the
 * v0.8.23 rebuild, which put back a second copy of `mergeFellBehind` that upstream had
 * moved to another file: "that is a serious problem". The ask: a line upstream deleted
 * that the fork's tree adds back fails unless the committed record lists it with a
 * reason, and a check that could not read upstream says so and fails when asked to be
 * strict.
 */
const UPSTREAM = `diff --git a/src/a.ts b/src/a.ts
index 1..2 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -3,6 +3,2 @@ export class A {
-  private mergeFellBehind(cardId: string): void {
-    const card = this.cards.get(cardId);
-    return undefined;
-  }
-  const moved = withinTheSameFile();
+  mergeNow(cardId: string): void {}
@@ -40,0 +37 @@
+  const moved = withinTheSameFile();
diff --git a/src/b c.ts b/src/b c.ts
--- a/src/b c.ts
+++ b/src/b c.ts
@@ -1 +0,0 @@
-export const gone = "only upstream's file";
`;
const FORK = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -9,0 +10,5 @@
+  private mergeFellBehind(cardId: string): void {
+\t\tconst card = this.cards.get(cardId);  
+    return undefined;
+  }
+  const theForksOwn = somethingNew();
`;

describe("the lines upstream deleted that the fork adds back", () => {
  it("are found by file, trimmed, less a line too short to say anything", () => {
    expect(putBackLines(diffLines(UPSTREAM), diffLines(FORK))).toEqual([
      { file: "src/a.ts", line: "const card = this.cards.get(cardId);" },
      { file: "src/a.ts", line: "private mergeFellBehind(cardId: string): void {" },
    ]);
    expect(countsAsLine("return undefined;")).toBe(false);
    expect(countsAsLine("====================")).toBe(false);
    expect(countsAsLine("const card = this.cards.get(cardId);")).toBe(true);
  });

  it("leave out a line upstream only moved within the file, and a file's name may hold a space", () => {
    const upstream = diffLines(UPSTREAM);
    expect(upstream.get("src/a.ts")?.has("const moved = withinTheSameFile();")).toBe(false);
    expect(upstream.get("src/a.ts")?.get("mergeNow(cardId: string): void {}")).toBe(1);
    expect([...(upstream.get("src/b c.ts")?.entries() ?? [])]).toEqual([
      [`export const gone = "only upstream's file";`, -1],
    ]);
  });

  it("leave out a line upstream's file still holds somewhere, and a file a tool writes", () => {
    const held = (file: string, line: string) =>
      file === "src/a.ts" && line === "const card = this.cards.get(cardId);";
    expect(putBackLines(diffLines(UPSTREAM), diffLines(FORK), held)).toEqual([
      { file: "src/a.ts", line: "private mergeFellBehind(cardId: string): void {" },
    ]);
    const lock = (text: string) => text.replaceAll("src/a.ts", "pnpm-lock.yaml");
    expect(putBackLines(diffLines(lock(UPSTREAM)), diffLines(lock(FORK)))).toEqual([]);
  });
});

describe("the record of lines kept", () => {
  const line = "private mergeFellBehind(cardId: string): void {";
  const found = [{ file: "src/a.ts", line }];

  it("passes a listed line and refuses one it lacks, naming the file, the line and the record", () => {
    expect(
      putBackProblems(found, [{ file: "src/a.ts", line, reason: "The fork's own caller." }]),
    ).toEqual([]);
    const [problem, ...rest] = putBackProblems(found, []);
    expect(rest).toEqual([]);
    expect(problem).toContain("src/a.ts: the fork puts back a line upstream deleted");
    expect(problem).toContain(line);
    expect(problem).toContain(PUT_BACK_FILE);
  });

  it("refuses an entry with no reason and one whose line is no longer put back", () => {
    expect(putBackProblems(found, [{ file: "src/a.ts", line, reason: " " }])).toEqual([
      `${PUT_BACK_FILE}: the entry for src/a.ts (${line}) gives no reason`,
    ]);
    expect(putBackProblems([], [{ file: "src/a.ts", line, reason: "Once needed." }])).toEqual([
      `${PUT_BACK_FILE}: the entry for src/a.ts names a line that is no longer put back, so remove it: ${line}`,
    ]);
  });

  it("is committed, names the upstream commit the fork stood on before, and gives each line a reason", () => {
    const record = readRecord(join(__dirname, ".."));
    expect(record.previous.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(record.previous.name).not.toBe("");
    for (const entry of record.allow) expect(entry.reason.trim(), entry.line).not.toBe("");
  });
});

describe("the branch check", () => {
  it("is one of the scripts pnpm check:changed runs, from pnpm check", () => {
    const scripts = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ).scripts;
    expect(checkScripts(scripts.check).map(([script]) => script)).toContain(
      "scripts/fork_put_back_check.ts",
    );
  });
});

describe("a working copy read with real git", () => {
  const run = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "T",
        GIT_AUTHOR_EMAIL: "t@example.com",
        GIT_COMMITTER_NAME: "T",
        GIT_COMMITTER_EMAIL: "t@example.com",
      },
    }).trim();
  const OLD = "  private mergeFellBehind(cardId: string): void {}\n";
  const KEPT = "  private const stays = everyVersionHasThis();\n";
  const file = (...body: string[]) => `export class A {\n${body.join("")}}\n`;

  /** An upstream with two releases, the second deleting a line, and where a fork of it goes. */
  function world() {
    const dir = scratchDir("fork-put-back-test-");
    const remote = join(dir, "upstream");
    const fork = join(dir, "fork");
    mkdirSync(join(remote, "src"), { recursive: true });
    run(remote, "init", "-q", "-b", "main");
    run(remote, "config", "uploadpack.allowAnySHA1InWant", "true");
    const release = (text: string) => {
      writeFileSync(join(remote, "src/a.ts"), text);
      run(remote, "add", "--", "src/a.ts");
      run(remote, "commit", "-q", "-m", "release");
      return run(remote, "rev-parse", "HEAD");
    };
    const previous = release(file(KEPT, OLD));
    const current = release(file(KEPT));
    return { remote, fork, previous, current };
  }

  it("finds the line in files not yet committed, and nothing once it is deleted again", () => {
    const { remote, fork, previous, current } = world();
    run(remote, "clone", "-q", remote, fork);
    writeFileSync(join(fork, "src/a.ts"), file(KEPT, OLD, KEPT));
    expect(readPutBacks(fork, previous, current)).toEqual({
      found: [{ file: "src/a.ts", line: OLD.trim() }],
      fetched: false,
    });
    writeFileSync(join(fork, "src/a.ts"), file(KEPT, KEPT));
    expect(readPutBacks(fork, previous, current)).toEqual({ found: [], fetched: false });
  });

  it("fetches upstream's commits to a throwaway repository when the clone lacks them, leaving it unshallow", () => {
    const { remote, fork, previous, current } = world();
    // A fork whose history holds neither upstream commit, as a squashed or shallow one does.
    mkdirSync(join(fork, "src"), { recursive: true });
    run(fork, "init", "-q", "-b", "main");
    writeFileSync(join(fork, "src/a.ts"), file(KEPT, OLD));
    run(fork, "add", "--", "src/a.ts");
    run(fork, "commit", "-q", "-m", "fork");
    const config = readFileSync(join(fork, ".git/config"), "utf8");
    expect(readPutBacks(fork, previous, current, `file://${remote}`)).toEqual({
      found: [{ file: "src/a.ts", line: OLD.trim() }],
      fetched: true,
    });
    expect(readFileSync(join(fork, ".git/config"), "utf8")).toBe(config);
    expect(() => run(fork, "cat-file", "-e", current)).toThrow();
    expect(run(fork, "rev-parse", "--is-shallow-repository")).toBe("false");
  });

  it("says it could not read, and finds nothing, when the commits cannot be fetched either", () => {
    const { fork, previous, current } = world();
    mkdirSync(fork);
    run(fork, "init", "-q", "-b", "main");
    run(fork, "commit", "-q", "--allow-empty", "-m", "fork");
    const read = readPutBacks(fork, previous, current, `file://${join(fork, "no-such-upstream")}`);
    expect(read.found).toEqual([]);
    expect(read.unread).toContain(`could not fetch ${previous.slice(0, 9)} ${current.slice(0, 9)}`);
  });
});
