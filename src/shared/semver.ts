/**
 * Semantic Versioning 2.0.0 precedence (semver.org section 11), for the
 * update reader's channel versions (docs/alpha.md "Update channels"):
 * `0.1.25-alpha.10` is newer than `0.1.25-alpha.2`, a stable `0.1.25` is
 * newer than any `0.1.25-alpha.N`, and the next numeric core is newer than
 * both. Build metadata changes nothing, but for a fork build's date and time
 * (`buildStamp`).
 */

export type SemVer = {
  major: string;
  minor: string;
  patch: string;
  /** Dot-separated prerelease identifiers; empty for a stable version. */
  prerelease: string[];
  build: string[];
};

// semver.org's own grammar; numeric identifiers carry no leading zero.
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

const NUMERIC = /^\d+$/;

/** A strict SemVer: no leading `v`, no surrounding space. */
export function parseSemver(version: string): SemVer | null {
  const match = SEMVER.exec(version);
  if (!match) return null;
  return {
    major: match[1] as string,
    minor: match[2] as string,
    patch: match[3] as string,
    prerelease: match[4] ? match[4].split(".") : [],
    build: match[5] ? match[5].split(".") : [],
  };
}

/** Numeric identifiers without leading zeros: longer is larger, then by digit. */
function compareNumeric(a: string, b: string): number {
  if (a.length !== b.length) return a.length > b.length ? 1 : -1;
  return a === b ? 0 : a > b ? 1 : -1;
}

function compareIdentifier(a: string, b: string): number {
  const aNumeric = NUMERIC.test(a);
  const bNumeric = NUMERIC.test(b);
  if (aNumeric && bNumeric) return compareNumeric(a, b);
  // A numeric identifier has lower precedence than an alphanumeric one.
  if (aNumeric) return -1;
  if (bNumeric) return 1;
  return a === b ? 0 : a > b ? 1 : -1;
}

function comparePrerelease(a: string[], b: string[]): number {
  // A version without a prerelease outranks the same core with one.
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    const diff = compareIdentifier(a[index] as string, b[index] as string);
    if (diff !== 0) return diff;
  }
  return a.length === b.length ? 0 : a.length > b.length ? 1 : -1;
}

/** `20261218.1430`: a fork build's date and 24-hour time, year first. */
const STAMP = /^\d{4}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\.(?:[01]\d|2[0-3])[0-5]\d$/;

/** When a fork build was made, as its version names it, or "" when it names no time. */
function buildStamp(version: SemVer): string {
  const build = version.build.join(".");
  return STAMP.test(build) ? build : "";
}

/**
 * Returns >0 when a is newer than b, <0 when older, 0 for equal precedence,
 * and null when either is not a SemVer: an unreadable version is never
 * newer or older than anything. Where SemVer calls two versions equal, the
 * later build stamp is newer, and a stamped build is newer than the bare
 * number it stands on (docs/alpha.md, "Fork versions").
 */
export function compareSemver(a: string, b: string): number | null {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) return null;
  for (const part of ["major", "minor", "patch"] as const) {
    const diff = compareNumeric(left[part], right[part]);
    if (diff !== 0) return diff;
  }
  const diff = comparePrerelease(left.prerelease, right.prerelease);
  if (diff !== 0) return diff;
  // Stamps are the same width, so they order as text, and "" comes before any.
  const [leftStamp, rightStamp] = [buildStamp(left), buildStamp(right)];
  return leftStamp === rightStamp ? 0 : leftStamp > rightStamp ? 1 : -1;
}

/** True only when `candidate` is a readable version strictly newer than `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  return (compareSemver(candidate, current) ?? 0) > 0;
}

/** A fork counter: a whole number from 1, no leading zero. */
const FORK_COUNTER = /^[1-9]\d*$/;

/**
 * What a fork build's version says (docs/alpha.md, "Fork versions"): the
 * upstream version it stands on and when it was built. A fork never releases
 * under a bare upstream-looking number: its stable is `X.Y.Z+YYYYMMDD.HHMM`
 * and its alpha `X.Y.Z-alpha.R+YYYYMMDD.HHMM`, where R is the fork's own run
 * number. Builds made before versions carried the time count instead,
 * `X.Y.Z-fork.N` and `X.Y.Z-alpha.R.fork.N`; they stay installed and kept, so
 * they are still read.
 */
export type ForkVersion = { upstream: string; channel: "stable" | "alpha" } & (
  | { stamp: string }
  | { counter: number }
);

export function parseForkVersion(version: string): ForkVersion | null {
  const parsed = parseSemver(version);
  if (!parsed) return null;
  const upstream = `${parsed.major}.${parsed.minor}.${parsed.patch}`;
  const pre = parsed.prerelease;
  const alphaRun = pre[0] === "alpha" && FORK_COUNTER.test(pre[1] ?? "");
  if (parsed.build.length > 0) {
    const stamp = buildStamp(parsed);
    if (stamp === "") return null;
    if (pre.length === 0) return { upstream, channel: "stable", stamp };
    return pre.length === 2 && alphaRun ? { upstream, channel: "alpha", stamp } : null;
  }
  const [word, count = ""] = pre.slice(-2);
  if (word !== "fork" || !FORK_COUNTER.test(count)) return null;
  const counter = Number(count);
  if (pre.length === 2) return { upstream, channel: "stable", counter };
  return pre.length === 4 && alphaRun ? { upstream, channel: "alpha", counter } : null;
}

export function isForkVersion(version: string): boolean {
  return parseForkVersion(version) !== null;
}

export function isStableVersion(version: string): boolean {
  const parsed = parseSemver(version);
  if (parsed && parsed.prerelease.length === 0 && parsed.build.length === 0) return true;
  return parseForkVersion(version)?.channel === "stable";
}

/**
 * An alpha logical version: exactly `X.Y.Z-alpha.N`, N numeric, no build
 * metadata, or a fork's alpha (`parseForkVersion`).
 */
export function isAlphaVersion(version: string): boolean {
  const parsed = parseSemver(version);
  if (!parsed) return false;
  const [first, run = ""] = parsed.prerelease;
  if (parsed.build.length === 0 && parsed.prerelease.length === 2)
    return first === "alpha" && NUMERIC.test(run);
  return parseForkVersion(version)?.channel === "alpha";
}
