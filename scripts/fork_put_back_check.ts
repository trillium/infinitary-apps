/**
 * The put-back check (.capabilities/fork-put-back-check.md): a line upstream
 * deleted between the upstream commit the fork stood on before and the one it
 * carries now, which the fork's tree adds back in the same file, fails unless
 * `.capabilities/fork_put-back.json` lists it with a reason. A rebuild or a
 * merge that resolves a conflict towards the fork's old side puts such lines
 * back without anyone choosing to, as the v0.8.23 rebuild did with a second
 * copy of `mergeFellBehind`.
 *
 *   node scripts/fork_put_back_check.ts            checks the working tree
 *   node scripts/fork_put_back_check.ts --strict   fails where upstream's commits cannot be read
 *   node scripts/fork_put_back_check.ts --list     prints every put-back line as an allow entry
 *
 * Both upstream commits come from committed files: the earlier one from
 * `.capabilities/fork_put-back.json`, the one carried now from
 * `.capabilities/upstream-sync.md`. A clone that lacks either gets it fetched
 * into a throwaway repository that borrows this clone's objects, never into
 * the working copy (a shallow fetch there would make the shared clone
 * shallow). Where that fetch fails too, the check says it was skipped and
 * passes, unless it was asked to be strict (`--strict`, or `CI` set): then it
 * fails, since a check that cannot read is not a check that passed. Plain Node
 * type stripping, no install.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { carriedCommit } from "./upstream-files.ts";

export const PUT_BACK_FILE = ".capabilities/fork_put-back.json";

/** A put-back line the fork keeps, and why. */
export type AllowEntry = { file: string; line: string; reason: string };
/** The committed record: the upstream commit the fork stood on before the one it carries, and the lines kept. */
export type PutBackRecord = { previous: { name: string; commit: string }; allow: AllowEntry[] };
export type PutBack = { file: string; line: string };

/** A line counts when it says something: at least this many characters once trimmed, and a letter or digit among them. */
export const SHORTEST_LINE = 20;

/** Whether a trimmed line is worth comparing; braces, `});`, `return;` and the like recur everywhere. */
export function countsAsLine(line: string): boolean {
  return line.length >= SHORTEST_LINE && /[A-Za-z0-9]/.test(line);
}

/** Paths whose lines are written by a tool, not chosen: a lockfile, a generated file, a snapshot. */
export function isWrittenByTool(path: string): boolean {
  return /(?:^|\/)pnpm-lock\.yaml$|\.generated\.|\/generated\/|\.snap$|^\.capabilities\/upstream-code-files\.txt$/.test(path);
}

/**
 * How many more times (or, below zero, fewer) each trimmed line stands in each
 * file after a `git diff -U0 --no-renames` than before it. A line the diff
 * only moves within a file nets to nothing and is left out.
 */
export function diffLines(diff: string): Map<string, Map<string, number>> {
  const byFile = new Map<string, Map<string, number>>();
  let lines: Map<string, number> | undefined;
  let inHunk = false;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("diff --git ")) {
      // `--no-renames` gives both sides one path, so the half after ` b/` is it.
      const text = raw.slice("diff --git a/".length);
      const path = text.slice(0, (text.length - " b/".length) / 2);
      lines = byFile.get(path) ?? new Map();
      byFile.set(path, lines);
      inHunk = false;
      continue;
    }
    if (raw.startsWith("@@")) {
      inHunk = true;
      continue;
    }
    const change = raw[0] === "+" ? 1 : raw[0] === "-" ? -1 : 0;
    if (!inHunk || !lines || !change) continue;
    const line = raw.slice(1).trim();
    if (countsAsLine(line)) lines.set(line, (lines.get(line) ?? 0) + change);
  }
  for (const [path, counts] of byFile) {
    for (const [line, net] of counts) if (!net) counts.delete(line);
    if (!counts.size || isWrittenByTool(path)) byFile.delete(path);
  }
  return byFile;
}

/**
 * Each line upstream took out of a file and the fork left more of in the same
 * file, in file then line order. `upstreamHas` answers whether upstream's file
 * still holds the line somewhere: one it does is a common line upstream has
 * fewer of (`return true;`, `description:`), not one it removed.
 */
export function putBackLines(
  upstream: ReadonlyMap<string, ReadonlyMap<string, number>>,
  fork: ReadonlyMap<string, ReadonlyMap<string, number>>,
  upstreamHas: (file: string, line: string) => boolean = () => false,
): PutBack[] {
  const found: PutBack[] = [];
  for (const [file, counts] of upstream) {
    const added = fork.get(file);
    if (!added) continue;
    for (const [line, net] of counts)
      if (net < 0 && (added.get(line) ?? 0) > 0 && !upstreamHas(file, line)) found.push({ file, line });
  }
  const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return found.sort((a, b) => byName(a.file, b.file) || byName(a.line, b.line));
}

const key = (entry: PutBack): string => `${entry.file}\n${entry.line}`;

/** One refusal per put-back line the record lacks, per entry without a reason, and per entry that names no put-back line any more. */
export function putBackProblems(found: readonly PutBack[], allow: readonly AllowEntry[]): string[] {
  const allowed = new Map(allow.map((entry) => [key(entry), entry]));
  const seen = new Set(found.map(key));
  const problems: string[] = [];
  for (const entry of found)
    if (!allowed.has(key(entry)))
      problems.push(
        `${entry.file}: the fork puts back a line upstream deleted: ${entry.line}\n    Delete it as upstream did, or list it in ${PUT_BACK_FILE} with the reason the fork needs it.`,
      );
  for (const entry of allow) {
    if (!entry.reason?.trim()) problems.push(`${PUT_BACK_FILE}: the entry for ${entry.file} (${entry.line}) gives no reason`);
    if (!seen.has(key(entry)))
      problems.push(`${PUT_BACK_FILE}: the entry for ${entry.file} names a line that is no longer put back, so remove it: ${entry.line}`);
  }
  return problems;
}

export function readRecord(root: string): PutBackRecord {
  const record = JSON.parse(readFileSync(join(root, PUT_BACK_FILE), "utf8")) as PutBackRecord;
  if (!/^[0-9a-f]{40}$/.test(record.previous?.commit ?? "")) throw new Error(`${PUT_BACK_FILE} names no earlier upstream commit`);
  if (!Array.isArray(record.allow)) throw new Error(`${PUT_BACK_FILE} has no allow list`);
  return record;
}

const git = (args: string[], cwd = "."): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

const has = (commit: string, gitDir: string): boolean => {
  try {
    git(["--git-dir", gitDir, "cat-file", "-e", `${commit}^{tree}`]);
    return true;
  } catch {
    return false;
  }
};

const firstLine = (error: unknown): string => String((error as { stderr?: string }).stderr || error).split("\n")[0] ?? "";

/** Paths in chunks short enough for one command line. */
function chunks(paths: readonly string[], size = 400): string[][] {
  const out: string[][] = [];
  for (let at = 0; at < paths.length; at += size) out.push(paths.slice(at, at + size));
  return out;
}

/**
 * The put-back lines of the tree at `root`: its working files where this clone
 * holds both upstream commits, else its HEAD, read from a throwaway repository
 * that fetched them. `unread` says why neither worked.
 */
export function readPutBacks(root: string, previous: string, current: string, remote?: string): { found: PutBack[]; unread?: string; fetched?: boolean } {
  const ownDir = resolve(root, git(["rev-parse", "--git-common-dir"], root).trim());
  let gitDir = ownDir;
  let scratch: string | undefined;
  // Without a second commit, git compares with the working files, so a change not yet committed counts.
  let forkSide: string[] = [];
  try {
    const missing = [previous, current].filter((commit) => !has(commit, ownDir));
    if (missing.length) {
      scratch = mkdtempSync(join(tmpdir(), "fork-put-back-"));
      git(["init", "--quiet", "--bare", scratch]);
      mkdirSync(join(scratch, "objects", "info"), { recursive: true });
      writeFileSync(join(scratch, "objects", "info", "alternates"), `${join(ownDir, "objects")}\n`);
      // A shallow clone (CI's checkout) lacks its commits' parents: the throwaway repository takes its
      // boundary, and the fetch leaves the clone's refs out of its negotiation, or git walks into them.
      if (existsSync(join(ownDir, "shallow"))) writeFileSync(join(scratch, "shallow"), readFileSync(join(ownDir, "shallow")));
      const from =
        remote ??
        (() => {
          try {
            return git(["remote", "get-url", "upstream"], root).trim();
          } catch {
            return "https://github.com/infinitary-labs/infinitary-apps.git";
          }
        })();
      try {
        git(["-c", "core.alternateRefsCommand=true", "fetch", "--quiet", "--depth=1", "--no-tags", from, ...missing], scratch);
      } catch (error) {
        return { found: [], unread: `could not fetch ${missing.map((commit) => commit.slice(0, 9)).join(" ")} from ${from}: ${firstLine(error)}` };
      }
      gitDir = scratch;
      forkSide = [git(["rev-parse", "HEAD"], root).trim()];
    }
    const diff = (args: string[]): string =>
      gitDir === ownDir ? git(["diff", "-U0", "--no-renames", ...args], root) : git(["--git-dir", gitDir, "diff", "-U0", "--no-renames", ...args]);
    const forkAdded = diffLines(diff([current, ...forkSide]));
    const upstreamDeleted = new Map<string, Map<string, number>>();
    // Upstream's whole diff is far larger than the fork's, so only the files the fork adds lines to are read.
    for (const paths of chunks([...forkAdded.keys()]))
      for (const [file, lines] of diffLines(diff([previous, current, "--", ...paths]))) upstreamDeleted.set(file, lines);
    // Upstream's file as it stands now, read once per file and only for a file with a line in doubt.
    const files = new Map<string, Set<string>>();
    const upstreamHas = (file: string, line: string): boolean => {
      let lines = files.get(file);
      if (!lines) {
        let text = "";
        try {
          text = git(["--git-dir", gitDir, "show", `${current}:${file}`]);
        } catch {
          // Upstream deleted the whole file, so it holds no line of it.
        }
        lines = new Set(text.split("\n").map((each) => each.trim()));
        files.set(file, lines);
      }
      return lines.has(line);
    };
    return { found: putBackLines(upstreamDeleted, forkAdded, upstreamHas), fetched: Boolean(scratch) };
  } catch (error) {
    return { found: [], unread: firstLine(error) };
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.chdir(dirname(dirname(fileURLToPath(import.meta.url))));
  const args = process.argv.slice(2);
  const strict = args.includes("--strict") || Boolean(process.env.CI);
  if (!existsSync(PUT_BACK_FILE)) {
    console.error(`fork_put_back_check: ${PUT_BACK_FILE} is missing`);
    process.exit(1);
  }
  const record = readRecord(".");
  const current = carriedCommit(".");
  const { found, unread, fetched } = readPutBacks(".", record.previous.commit, current);
  if (unread) {
    const said = `fork_put_back_check: could not compare upstream ${record.previous.name} ${record.previous.commit.slice(0, 9)} with ${current.slice(0, 9)} (${unread})`;
    if (strict) {
      console.error(`${said}; asked to be strict, so this fails. Fetch them: git fetch upstream --tags`);
      process.exit(1);
    }
    console.log(`${said}; SKIPPED, nothing was checked. Fetch them (git fetch upstream --tags) or run with --strict to fail here.`);
    process.exit(0);
  }
  if (args.includes("--list")) {
    const reasons = new Map(record.allow.map((entry) => [key(entry), entry.reason]));
    console.log(JSON.stringify(found.map((entry) => ({ ...entry, reason: reasons.get(key(entry)) ?? "" })), null, 2));
    process.exit(0);
  }
  const problems = putBackProblems(found, record.allow);
  for (const problem of problems) console.error(problem);
  if (problems.length) {
    console.error(`fork_put_back_check: ${problems.length} problem(s) among ${found.length} put-back line(s)`);
    process.exit(1);
  }
  console.log(
    `fork_put_back_check: ${found.length} line(s) upstream deleted between ${record.previous.name} and ${current.slice(0, 9)} are back, each listed with a reason${fetched ? " (upstream's commits fetched to a throwaway repository; HEAD checked, not the working files)" : ""}`,
  );
}
