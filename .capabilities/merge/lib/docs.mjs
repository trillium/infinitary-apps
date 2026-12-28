import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "./git.mjs";

/** The frontmatter block (with its closing fence) and the body after it. */
export function splitFrontmatter(text) {
  if (!text.startsWith("---\n")) return { front: "", body: text };
  const end = text.indexOf("\n---\n", 3);
  if (end < 0) return { front: "", body: text };
  return { front: text.slice(0, end + 5), body: text.slice(end + 5) };
}

/** Hunks of the line diff from a to b, as {removed, added, newStart} with newStart a 0-based index into b. */
export function lineHunks(a, b) {
  const dir = mkdtempSync(join(tmpdir(), "merge-helper-diff-"));
  try {
    writeFileSync(join(dir, "a"), a);
    writeFileSync(join(dir, "b"), b);
    const r = run("git", ["diff", "--no-index", "--unified=0", "--no-color", "--diff-algorithm=patience", "a", "b"], {
      cwd: dir,
    });
    const hunks = [];
    let hunk = null;
    for (const line of r.stdout.split("\n")) {
      const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (head) {
        const addedCount = head[4] === undefined ? 1 : Number(head[4]);
        const start = Number(head[3]);
        hunk = { removed: [], added: [], newStart: addedCount === 0 ? start : start - 1 };
        hunks.push(hunk);
      } else if (hunk && line.startsWith("+")) hunk.added.push(line.slice(1));
      else if (hunk && line.startsWith("-")) hunk.removed.push(line.slice(1));
    }
    return hunks;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function countSeq(haystack, needle) {
  let n = 0;
  for (let at = indexOfSeq(haystack, needle, 0); at >= 0; at = indexOfSeq(haystack, needle, at + 1)) n++;
  return n;
}

function indexOfSeq(haystack, needle, from) {
  if (needle.length === 0) return -1;
  outer: for (let i = from; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/**
 * A translated docs page after an upstream merge: upstream's page, with each change the fork
 * made to its own copy since the merge base carried across. An insertion goes after the same
 * preceding lines (up to three, so a blank line alone is not an anchor); a replacement goes
 * where upstream still has the replaced lines. The frontmatter is upstream's, because the
 * `source` fingerprints are rewritten by --stamp afterwards.
 *
 * Returns the text and the notes for fork changes that found no place or more than one, which the caller reports.
 */
export function spliceDoc(baseText, oursText, theirsText) {
  const base = splitFrontmatter(baseText ?? "");
  const ours = splitFrontmatter(oursText);
  const theirs = splitFrontmatter(theirsText);
  const notes = [];
  const result = theirs.body.split("\n");
  const oursLines = ours.body.split("\n");
  let cursor = 0;
  for (const hunk of lineHunks(base.body, ours.body)) {
    if (hunk.removed.length > 0) {
      const at = indexOfSeq(result, hunk.removed, cursor);
      const places = countSeq(result, hunk.removed);
      if (places > 1 || hunk.removed.every((l) => l.trim() === "")) {
        notes.push({ kind: "fork-edit-ambiguous", removed: hunk.removed, added: hunk.added });
      } else if (at >= 0) {
        result.splice(at, hunk.removed.length, ...hunk.added);
        cursor = at + hunk.added.length;
      } else {
        notes.push({ kind: "fork-edit-not-found", removed: hunk.removed, added: hunk.added });
      }
      continue;
    }
    let placed = false;
    for (let k = Math.min(3, hunk.newStart); k >= 1 && !placed; k--) {
      const window = oursLines.slice(hunk.newStart - k, hunk.newStart);
      if (window.every((l) => l.trim() === "")) continue;
      const places = countSeq(result, window);
      if (places === 0) continue;
      if (places > 1) {
        notes.push({ kind: "fork-insertion-ambiguous", anchor: window, added: hunk.added });
        placed = true;
        break;
      }
      const at = indexOfSeq(result, window, 0);
      result.splice(at + k, 0, ...hunk.added);
      cursor = at + k + hunk.added.length;
      placed = true;
    }
    if (!placed) notes.push({ kind: "fork-insertion-not-found", added: hunk.added });
  }
  return { text: theirs.front + result.join("\n"), notes };
}
