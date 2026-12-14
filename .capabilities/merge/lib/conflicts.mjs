import { readHunks } from "./hunks.mjs";

/**
 * The conflict hunks of one file written with diff3 markers, each side joined into one string. base is null for a hunk whose
 * markers carry no base section. The marker parser itself is readHunks.
 */
export function parseConflicts(text) {
  return readHunks(text).map((h) => ({
    index: h.index,
    startLine: h.start + 1,
    base: h.base === null ? null : h.base.join("\n"),
    fork: h.fork.join("\n"),
    upstream: h.upstream.join("\n"),
  }));
}

export function hasConflictMarkers(text) {
  return /^<<<<<<< /m.test(text) && /^>>>>>>> /m.test(text);
}

const PATH = /[\w.@+-]+(?:\/[\w.@+-]+)+/g;

/** Paths each .capabilities entry names anywhere in its text, as {name, paths}. */
export function entryPaths(entries) {
  return entries.map(({ name, text }) => ({ name, paths: [...new Set(text.match(PATH) ?? [])] }));
}

/** The entries whose paths are this file, or a folder holding it. */
export function entriesTouching(file, index) {
  return index
    .filter(({ paths }) => paths.some((p) => file === p || file.startsWith(`${p.replace(/\/$/, "")}/`)))
    .map(({ name }) => name);
}
