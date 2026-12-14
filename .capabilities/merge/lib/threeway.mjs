// The plain 3-way line rule for one conflict hunk: keep every line either side added and drop every line either side deleted.
// Lines are compared trimmed and blank lines are never compared, so a blank separator says nothing about what changed; an indentation-only edit to a kept line is carried by writeByRule.

export const trimmed = (lines) => (lines ?? []).map((l) => l.trim()).filter((l) => l !== "");

/** Biggest hunk (lines of base times lines of a side) the quadratic alignment takes on; larger ones go to a model. */
const MAX_CELLS = 4_000_000;

/**
 * Aligns one side to the base by longest common subsequence of trimmed lines. keep[i] says base line i survives on the side;
 * at[i] is the side's own text of a kept line, ins[p] holds the side's lines that sit before base line p (p equal to base.length means after the last one).
 */
export function align(base, side) {
  const a = base.map((l) => l.trim());
  const b = side.map((l) => l.trim());
  if (a.length * b.length > MAX_CELLS) return null;
  const w = b.length + 1;
  const dp = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }
  const keep = new Array(a.length).fill(false);
  const at = new Array(a.length).fill(null);
  const ins = Array.from({ length: a.length + 1 }, () => []);
  let i = 0;
  let j = 0;
  while (j < b.length) {
    if (i < a.length && a[i] === b[j]) {
      keep[i] = true;
      at[i] = side[j];
      i++;
      j++;
    } else if (i < a.length && dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++;
    else ins[i].push(side[j++]);
  }
  return { keep, at, ins };
}

/** What the plain rule keeps, as trimmed lines. */
export function expectedLines(fork, base, upstream) {
  const F = new Set(trimmed(fork));
  const B = new Set(trimmed(base));
  const U = new Set(trimmed(upstream));
  const out = new Set();
  for (const l of F) if (!B.has(l) || U.has(l)) out.add(l);
  for (const l of U) if (!B.has(l)) out.add(l);
  return out;
}

/**
 * Two runs of lines added at one place, fork's before upstream's. Only a run both sides wrote identically is written once: a closing brace
 * or comment end that both sides added is two lines of two blocks, not one line twice.
 */
function mergeRuns(forkRun, upstreamRun) {
  const a = forkRun.map((l) => l.trim());
  const b = upstreamRun.map((l) => l.trim());
  return a.length === b.length && a.every((l, i) => l === b[i]) ? forkRun : [...forkRun, ...upstreamRun];
}

const counts = (lines) => {
  const m = new Map();
  for (const l of trimmed(lines)) m.set(l, (m.get(l) ?? 0) + 1);
  return m;
};

/**
 * The hunk the plain rule writes, fork's added lines before upstream's at the same place, or null when the hunk is too large to align,
 * the written lines are not the lines the rule keeps, or a line with words in it that both sides added lands twice, which a move can cause.
 */
export function writeByRule({ fork, base, upstream }) {
  const f = align(base, fork);
  const u = align(base, upstream);
  if (!f || !u) return null;
  const out = [];
  for (let p = 0; p <= base.length; p++) {
    out.push(...mergeRuns(f.ins[p], u.ins[p]));
    if (p < base.length && f.keep[p] && u.keep[p]) {
      // A kept line may differ from the base only in its indentation; the side that changed it wins, unless the other side added lines (they would not match its indentation) or both edited it differently, which are not this rule's to settle.
      const fl = f.at[p];
      const ul = u.at[p];
      if (fl !== base[p] && ul !== base[p] && fl !== ul) return null;
      // The other side's added lines sit at the base's indentation, so they would not line up with a re-indented line.
      const otherAdds = (fl !== base[p] ? u : f).ins.some((run) => run.length > 0);
      if (fl !== ul && otherAdds) return null;
      out.push(fl !== base[p] ? fl : ul);
    }
  }
  const want = expectedLines(fork, base, upstream);
  const got = counts(out);
  if (got.size !== want.size || [...want].some((l) => !got.has(l))) return null;
  const inFork = counts(fork);
  const inUpstream = counts(upstream);
  for (const [l, n] of got) if (/[A-Za-z0-9]/.test(l) && inFork.has(l) && inUpstream.has(l) && n > Math.max(inFork.get(l), inUpstream.get(l))) return null;
  return out;
}

const tokens = (lines) => new Set(lines.join(" ").match(/[A-Za-z_$][A-Za-z0-9_$]*|\d+/g) ?? []);

/** The rules' reasons a hunk needs judgment; an empty list means the rules call it safe. */
export function rulesReasons({ fork, base, upstream }) {
  const O = trimmed(fork);
  const B = trimmed(base);
  const T = trimmed(upstream);
  const sO = new Set(O);
  const sT = new Set(T);
  const sB = new Set(B);
  const oadd = O.filter((l) => !sB.has(l));
  const tadd = T.filter((l) => !sB.has(l));
  const odel = B.filter((l) => !sO.has(l));
  const tdel = B.filter((l) => !sT.has(l));
  const reasons = [];
  if (tdel.some((l) => odel.includes(l)) && oadd.length && tadd.length) reasons.push("both edited the same base lines");
  if (odel.length && tdel.length && oadd.length && tadd.length) reasons.push("both sides replaced base lines");
  const upRemoved = [...tokens(tdel)].filter((x) => !tokens(T).has(x));
  const forkRemoved = [...tokens(odel)].filter((x) => !tokens(O).has(x));
  const oaddTokens = tokens(oadd);
  const taddTokens = tokens(tadd);
  if (upRemoved.some((x) => oaddTokens.has(x))) reasons.push("fork lines use what upstream removed");
  if (forkRemoved.some((x) => taddTokens.has(x))) reasons.push("upstream lines use what fork removed");
  if (tdel.length && oadd.length && !tadd.length) reasons.push("upstream deleted lines the fork built on");
  if (odel.length && tadd.length && !oadd.length) reasons.push("fork deleted lines upstream changed");
  return reasons;
}

/** A side's change to the base as a diff: '-' removed, '+' added, ' ' unchanged. */
export function sideDiff(base, side) {
  const x = align(base, side);
  if (!x) return base.map((l) => `-${l}`).concat(side.map((l) => `+${l}`));
  const out = [];
  for (let p = 0; p <= base.length; p++) {
    for (const l of x.ins[p]) out.push(`+${l}`);
    if (p < base.length) out.push(x.keep[p] ? ` ${base[p]}` : `-${base[p]}`);
  }
  return out;
}

/**
 * Drops lines the answer repeats from the context around the hunk, which the hunk's replacement must not carry. A line either side
 * carries is the hunk's own even when the context holds the same text, so only runs of lines neither side has are cut.
 */
export function trimContext(answer, before, after, { fork = [], upstream = [] } = {}) {
  let M = [...answer];
  const bn = trimmed(before);
  const an = trimmed(after);
  const own = new Set([...trimmed(fork), ...trimmed(upstream)]);
  const cuttable = (run) => run.length > 0 && run.every((l) => !own.has(l));
  for (let again = true; again && M.length; ) {
    again = false;
    for (let k = Math.min(M.length, bn.length); k > 0; k--) {
      const head = trimmed(M.slice(0, k));
      if (head.length === k && head.every((l, i) => l === bn[bn.length - k + i]) && cuttable(head)) {
        M = M.slice(k);
        again = true;
        break;
      }
    }
  }
  for (let again = true; again && M.length; ) {
    again = false;
    for (let k = Math.min(M.length, an.length); k > 0; k--) {
      const tail = trimmed(M.slice(-k));
      if (tail.length === k && tail.every((l, i) => l === an[i]) && cuttable(tail)) {
        M = M.slice(0, -k);
        again = true;
        break;
      }
    }
  }
  return M;
}

/** Checks a proposed hunk against the plain rule's hard facts; an empty object means it passes. */
export function violations(answer, { fork, base, upstream, before, after }) {
  const O = trimmed(fork);
  const B = trimmed(base);
  const T = trimmed(upstream);
  const sO = new Set(O);
  const sT = new Set(T);
  const sB = new Set(B);
  const M = trimmed(answer);
  const sM = new Set(M);
  const v = {};
  const bn = trimmed(before).slice(-3);
  const an = trimmed(after).slice(0, 3);
  const echo = [M[0], M[M.length - 1]].filter((l) => l !== undefined && (bn.includes(l) || an.includes(l)) && !sO.has(l) && !sT.has(l));
  if (echo.length) v.echo = [...new Set(echo)].sort();
  const upRemoved = B.filter((l) => sO.has(l) && !sT.has(l) && sM.has(l));
  const forkRemoved = B.filter((l) => sT.has(l) && !sO.has(l) && sM.has(l));
  if (upRemoved.length) v.keptUpstreamRemoved = upRemoved;
  if (forkRemoved.length) v.keptForkRemoved = forkRemoved;
  const droppedFork = O.filter((l) => !sB.has(l) && !sM.has(l));
  const droppedUp = T.filter((l) => !sB.has(l) && !sM.has(l));
  if (droppedFork.length) v.droppedForkAdded = droppedFork;
  if (droppedUp.length) v.droppedUpstreamAdded = droppedUp;
  return v;
}
