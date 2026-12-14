/**
 * The conflict hunks of one file written with diff3 markers. base is null for a hunk whose
 * markers carry no base section (a file merged without diff3 style).
 */
export function parseConflicts(text) {
  const lines = text.split("\n");
  const hunks = [];
  let state = null;
  let cur = null;
  lines.forEach((line, i) => {
    if (line.startsWith("<<<<<<< ")) {
      cur = { index: hunks.length, startLine: i + 1, fork: [], base: null, upstream: [] };
      state = "fork";
    } else if (state && line.startsWith("||||||| ")) {
      cur.base = [];
      state = "base";
    } else if (state && line === "=======") state = "upstream";
    else if (state && line.startsWith(">>>>>>> ")) {
      hunks.push({
        index: cur.index,
        startLine: cur.startLine,
        base: cur.base === null ? null : cur.base.join("\n"),
        fork: cur.fork.join("\n"),
        upstream: cur.upstream.join("\n"),
      });
      state = null;
      cur = null;
    } else if (state) cur[state].push(line);
  });
  return hunks;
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
