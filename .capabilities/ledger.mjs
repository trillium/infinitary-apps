// What the ledger's scripts share: which files are entries, which commits need a name, and how a
// name goes onto an entry's Commits line.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const DIR = ".capabilities";
const LINE = "- Commits:";
// Not entries: verify.sh skips them too.
const NOT_ENTRIES = ["README.md", "upstream-sync.md"];

export const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).trim();
export const succeeds = (...args) => {
  try {
    git(...args);
    return true;
  } catch {
    return false;
  }
};

const isEntry = (file) => file.endsWith(".md") && !file.includes("/") && !NOT_ENTRIES.includes(file);
export const entryFiles = () => readdirSync(DIR).filter(isEntry);
export const commitsLines = (text) => text.split("\n").filter((line) => line.startsWith(LINE));

/** The commit the fork's history starts after, as verify.sh reads it; undefined when it names none. */
export const base = () => readFileSync(join(DIR, "verify.sh"), "utf8").match(/^BASE=(\S+)/m)?.[1];

/** The paths that differ between two versions, a rename counted at both ends. */
const changed = (from, to, ...only) =>
  git("diff", "--name-only", "--no-renames", "-z", ...only, from, to).split("\0").filter(Boolean);

/** Whether the step between two versions changes more than the ledger and the release notes. */
export const needsEntry = (from, to) =>
  changed(from, to).some((path) => !path.startsWith(`${DIR}/`) && !path.startsWith("release-notes/"));

/** Whether the entry's Commits line reads none yet at that version. */
const marked = (version, file) => {
  const blob = `${version}:${DIR}/${file}`;
  return succeeds("cat-file", "-e", blob) && commitsLines(git("show", blob)).some((line) => /\bnone yet\b/.test(line));
};

/**
 * The one entry the step between two versions belongs to: the only one it edits, or among several
 * the only one it marked none yet. Throws saying what is wrong otherwise.
 */
export function entryOf(from, to) {
  const edited = changed(from, to, "--diff-filter=d")
    .filter((path) => path.startsWith(`${DIR}/`))
    .map((path) => path.slice(DIR.length + 1))
    .filter(isEntry);
  // Words that were there before belong to an earlier change still waiting for its own name.
  const waiting = edited.filter((file) => marked(to, file) && !marked(from, file));
  const [only] = waiting.length ? waiting : edited;
  if (!only) throw new Error(`it edits no entry in ${DIR}`);
  if (waiting.length > 1) throw new Error(`it marks ${waiting.length} entries none yet: ${waiting.join(", ")}`);
  if (!waiting.length && edited.length > 1)
    throw new Error(`it edits ${edited.length} entries and marks none of them none yet: ${edited.join(", ")}`);
  return only;
}

// The wordings the ledger has used for a commit that had not landed yet. Anything else was
// written to be kept, or needs a person to read it.
const stale = [
  /^[\s,;]*none yet\b.*$/,
  /^\s*named by the docs commit that follows the landing$/,
  /^\s*this change$/,
  /^;.*\bnamed here once it lands$/,
];

/** An entry's text with the commit on its Commits line, or undefined when the line already names it. */
export function named(text, file, name, subject) {
  const lines = commitsLines(text);
  if (lines.length !== 1) throw new Error(`${file} has ${lines.length} Commits lines, not one`);
  const [line] = lines;

  const [, listed, rest] = line.slice(LINE.length).match(/^((?:[\s,]*`[0-9a-f]{9}`)*)(.*)$/);
  const hashes = listed.match(/[0-9a-f]{9}/g) ?? [];
  if (hashes.includes(name)) return undefined;

  let tail = rest.trimEnd();
  if (stale.some((pattern) => pattern.test(tail))) tail = "";
  const titled = tail.match(/^(?:,\s*and)?\s*the commits? titled (.+)$/);
  if (titled) {
    const titles = titled[1].split(/ and (?=[a-z]+(?:\([^)]*\))?!?: )/);
    if (!titles.includes(subject)) throw new Error(`${file} waits for "${titled[1]}", and ${name} is "${subject}"`);
    const left = titles.filter((title) => title !== subject);
    tail = left.length ? `, and the commit${left.length > 1 ? "s" : ""} titled ${left.join(" and ")}` : "";
  } else if (tail) {
    throw new Error(`${file} has wording this script does not know on its Commits line: ${tail.trim()}`);
  }
  const names = [...hashes, name].map((hash) => `\`${hash}\``).join(" ");
  return text.replace(line, () => `${LINE} ${names}${tail}`);
}
