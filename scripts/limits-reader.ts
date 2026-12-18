/**
 * The limits ledger's reader (docs/agents-reach.md, "The limits ledger"):
 * the code the ledger reads, the named limits that code declares, and each
 * one out of step with the ledger `scripts/limits.ts` keeps. Plain Node type
 * stripping, no install.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { LimitEntry } from "./limits.ts";

/** The code the ledger reads: the host's, never the window's drawing or a test, and the phone check's command
 * deadlines (INF-5387's plan, piece 1), each of which rests on recorded times, and the size check's two lines
 * on AGENTS.md, the captain's picks. */
export const LIMIT_ROOTS = [
  "src/core",
  "src/shared",
  "src/main",
  "src/preload",
  "scripts/phone-deadlines.ts",
  "scripts/agent-memory.ts",
] as const;

/** A name is a limit's when one of its words, split at `_`, is one of these. */
export const LIMIT_WORDS = ["MAX", "MIN", "CAP", "LIMIT", "LIMITS", "BUDGET", "CEILING", "FLOOR"];

export type NamedLimit = { path: string; line: number; name: string };

/** Every named limit `text` declares, in order; a `const` a comment quotes declares none. */
export function namedLimitsIn(path: string, text: string): NamedLimit[] {
  const limits: NamedLimit[] = [];
  for (const match of text.matchAll(/^[ \t]*(?:export[ \t]+)?const[ \t]+([A-Z][A-Z0-9_]*)[ \t]*[:=]/gm)) {
    const name = match[1] ?? "";
    if (!name.split("_").some((word) => LIMIT_WORDS.includes(word))) continue;
    limits.push({ path, line: text.slice(0, match.index).split("\n").length, name });
  }
  return limits;
}

export function readsFile(path: string): boolean {
  return (
    LIMIT_ROOTS.some((root) => path === root || path.startsWith(`${root}/`)) &&
    /\.tsx?$/.test(path) &&
    !/\.test\.tsx?$/.test(path)
  );
}

export function limitProblems(
  limits: readonly NamedLimit[],
  ledger: Record<string, Record<string, LimitEntry>>,
  baseline: Record<string, Record<string, string>>,
): string[] {
  const problems: string[] = [];
  const found = new Set(limits.map((limit) => `${limit.path} ${limit.name}`));
  const reported = new Set<string>();
  for (const limit of limits) {
    const key = `${limit.path} ${limit.name}`;
    if (reported.has(key)) continue;
    reported.add(key);
    const classified = ledger[limit.path]?.[limit.name];
    const made = baseline[limit.path]?.[limit.name];
    if (classified && made !== undefined)
      problems.push(
        `${limit.path}:${limit.line}: ${limit.name} is in both LIMITS and BASELINE; keep the one entry that says what it rests on`,
      );
    else if (!classified && made === undefined)
      problems.push(
        `${limit.path}:${limit.line}: ${limit.name} is a named limit the ledger does not hold; add it to LIMITS in scripts/limits.ts with what it rests on and its way out, or, if it rests on a number the app made up, give that judgment to the agent instead (docs/agents-reach.md)`,
      );
    else if (classified && !classified.way.trim())
      problems.push(`${limit.path}:${limit.line}: ${limit.name} names no way out; say what work does when it meets the limit`);
    else if (made !== undefined && !made.trim())
      problems.push(`${limit.path}:${limit.line}: ${limit.name} names no way out; say what passes it, or "none yet"`);
  }
  for (const [part, entries] of [
    ["LIMITS", ledger],
    ["BASELINE", baseline],
  ] as const)
    for (const [path, names] of Object.entries(entries))
      for (const name of Object.keys(names))
        if (!found.has(`${path} ${name}`))
          problems.push(
            `scripts/limits.ts: ${part} holds ${name} in ${path}, which the code no longer declares; remove the entry${part === "BASELINE" ? ", and the baseline shrinks" : ""}`,
          );
  return problems;
}

/** Every named limit at `root`, in its tracked files and in new ones git does not ignore. */
export function namedLimits(root: string): NamedLimit[] {
  const paths = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...LIMIT_ROOTS],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  )
    .split("\0")
    .filter(readsFile);
  return paths.flatMap((path) => {
    try {
      return namedLimitsIn(path, readFileSync(resolve(root, path), "utf8"));
    } catch {
      // A tracked file deleted in the working copy.
      return [];
    }
  });
}
