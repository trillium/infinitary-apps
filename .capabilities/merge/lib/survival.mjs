/** Multiset of a file's meaningful lines: trimmed, and not a bare brace or blank. */
function counts(text) {
  const m = new Map();
  if (text === null) return m;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.length < 3) continue;
    m.set(line, (m.get(line) ?? 0) + 1);
  }
  return m;
}

const n = (m, k) => m.get(k) ?? 0;

/**
 * The nightly guide's survival check for one file. Each argument is the file's text at that
 * point, or null when it does not exist there.
 *
 * Lost: a line the fork added to the merge base (the fork has more copies than the base) that
 * the result has fewer copies of than the fork added. Resurrected: a line the fork removed
 * from the base that the result brings back beyond what upstream's own additions explain.
 * Both are compared by trimmed line, so a re-indent is not a loss.
 */
export function survival({ base, ours, theirs, result }) {
  const b = counts(base);
  const o = counts(ours);
  const t = counts(theirs);
  const r = counts(result);
  const lost = [];
  const resurrected = [];
  for (const [line, have] of o) {
    const added = have - n(b, line);
    if (added > 0 && n(r, line) < Math.min(have, added)) lost.push(line);
  }
  for (const [line, was] of b) {
    const removed = was - n(o, line);
    if (removed > 0 && n(r, line) > n(o, line) + Math.max(0, n(t, line) - was)) resurrected.push(line);
  }
  return { lost, resurrected };
}

/**
 * Compares every path the fork changed. `read(rev, path)` gives a text or null; `resultText(path)`
 * gives the result's text or null. Files in `skip` are left to their own merge rules.
 */
export function survivalAll({ paths, read, resultText, skip }) {
  const findings = [];
  for (const path of paths) {
    if (skip(path)) continue;
    const result = resultText(path);
    const ours = read("ours", path);
    if (ours === null) continue;
    const { lost, resurrected } = survival({
      base: read("base", path),
      ours,
      theirs: read("theirs", path),
      result,
    });
    if (result === null) {
      findings.push({ file: path, kind: "file-lost", lines: [] });
      continue;
    }
    if (lost.length > 0) findings.push({ file: path, kind: "lost", lines: lost });
    if (resurrected.length > 0) findings.push({ file: path, kind: "resurrected", lines: resurrected });
  }
  return findings;
}

/** The paths an entry's "Present in the tree" lines name, as {entry, path}. */
export function presentAnchors(entries) {
  const found = [];
  for (const { name, text } of entries) {
    for (const line of text.split("\n")) {
      if (!line.startsWith("- Present in the tree:")) continue;
      for (const m of line.matchAll(/`([^`]+)`/g)) found.push({ entry: name, path: m[1] });
    }
  }
  return found;
}
