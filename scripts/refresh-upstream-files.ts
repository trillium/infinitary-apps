/**
 * Writes the list of upstream's code files the fork's size check leaves
 * alone (scripts/upstream-files.ts) from upstream's tree at a commit: each
 * path git lists there that the size check reads as code. The fork's
 * upstream merge runs it with the merge's upstream side
 * (.capabilities/merge/README.md, step 3), so the list follows the files
 * upstream adds and removes, and the merge records that same commit in
 * .capabilities/upstream-sync.md (tests/upstream-files.test.ts holds the
 * two together). It reads only trees, so a clone without upstream's file
 * contents can run it.
 *
 *   node scripts/refresh-upstream-files.ts [<upstream commit>]   the commit .capabilities/upstream-sync.md records when none is named
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isCodeFile } from "./file-sizes.ts";
import { carriedCommit, UPSTREAM_CODE_FILES, upstreamFilesText } from "./upstream-files.ts";

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const commit = git(["rev-parse", "--verify", `${process.argv[2] ?? carriedCommit(root)}^{commit}`]).trim();
  const paths = git(["ls-tree", "-r", "-z", "--name-only", commit]).split("\0").filter(isCodeFile);
  writeFileSync(join(root, UPSTREAM_CODE_FILES), upstreamFilesText(commit, paths));
}
