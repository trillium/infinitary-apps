const CONTEXT = 8;

/**
 * The conflict hunks of one file in diff3 style, with the lines each holds, where they sit and the code around them.
 * A hunk with no base section has base null, which the router never labels.
 */
export function readHunks(text) {
  const lines = text.split("\n");
  const hunks = [];
  let cur = null;
  let state = null;
  lines.forEach((raw, i) => {
    // A CRLF file carries the carriage return on its marker lines too; the lines inside a hunk keep theirs.
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.startsWith("<<<<<<< ")) {
      cur = { index: hunks.length, start: i, end: -1, fork: [], base: null, upstream: [] };
      state = "fork";
    } else if (state && line.startsWith("||||||| ")) {
      cur.base = [];
      state = "base";
    } else if (state && line === "=======") state = "upstream";
    else if (state && line.startsWith(">>>>>>> ")) {
      cur.end = i;
      hunks.push(cur);
      cur = null;
      state = null;
    } else if (state) cur[state].push(raw);
  });
  hunks.forEach((h, k) => {
    const from = Math.max(k > 0 ? hunks[k - 1].end + 1 : 0, h.start - CONTEXT);
    h.before = lines.slice(from, h.start);
    const stop = Math.min(k + 1 < hunks.length ? hunks[k + 1].start : lines.length, h.end + 1 + CONTEXT);
    h.after = lines.slice(h.end + 1, stop);
  });
  return hunks;
}

/** The file's text with each hunk named in resolutions (index to lines) replaced by those lines; the others keep their markers. */
export function replaceHunks(text, resolutions) {
  const lines = text.split("\n");
  const out = [];
  let at = 0;
  for (const h of readHunks(text)) {
    if (!resolutions.has(h.index)) continue;
    out.push(...lines.slice(at, h.start), ...resolutions.get(h.index));
    at = h.end + 1;
  }
  out.push(...lines.slice(at));
  return out.join("\n");
}
