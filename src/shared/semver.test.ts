import { describe, expect, it } from "vitest";
import {
  compareSemver,
  isAlphaVersion,
  isForkVersion,
  isNewerVersion,
  isStableVersion,
  parseForkVersion,
  parseSemver,
} from "./semver";

describe("compareSemver", () => {
  it("orders numeric cores", () => {
    expect(compareSemver("1.2.3", "1.2.2")).toBe(1);
    expect(compareSemver("1.2.3", "1.10.0")).toBe(-1);
    expect(compareSemver("0.1.24", "0.1.24")).toBe(0);
    expect(compareSemver("10.0.0", "9.99.99")).toBe(1);
  });

  it("orders alpha runs numerically, not as text", () => {
    expect(compareSemver("0.1.25-alpha.10", "0.1.25-alpha.2")).toBe(1);
    expect(compareSemver("0.1.25-alpha.2", "0.1.25-alpha.10")).toBe(-1);
    expect(compareSemver("0.1.25-alpha.43", "0.1.25-alpha.43")).toBe(0);
  });

  it("ranks the matching stable above its alphas and the next core above both", () => {
    expect(compareSemver("0.1.25", "0.1.25-alpha.99")).toBe(1);
    expect(compareSemver("0.1.25-alpha.1", "0.1.25")).toBe(-1);
    expect(compareSemver("0.1.26-alpha.1", "0.1.25")).toBe(1);
    expect(compareSemver("0.2.0", "0.1.26-alpha.43")).toBe(1);
  });

  it("never compares an unreadable version", () => {
    for (const bad of ["", "v1.2.3", "1.2", "1.02.3", "1.2.3-alpha.01", " 1.2.3", "latest"]) {
      expect(parseSemver(bad)).toBeNull();
      expect(compareSemver(bad, "0.0.1")).toBeNull();
      expect(isNewerVersion(bad, "0.0.1")).toBe(false);
      expect(isNewerVersion("9.9.9", bad)).toBe(false);
    }
  });
});

describe("channel version shapes", () => {
  it("reads stable and alpha logical versions exactly", () => {
    expect(isStableVersion("0.1.25")).toBe(true);
    expect(isStableVersion("0.1.25-alpha.3")).toBe(false);
    expect(isStableVersion("0.1.25+build")).toBe(false);
    expect(isAlphaVersion("0.1.25-alpha.3")).toBe(true);
    for (const notAlpha of ["0.1.25", "0.1.25-alpha", "0.1.25-alpha.x", "0.1.25-beta.3"]) {
      expect(isAlphaVersion(notAlpha)).toBe(false);
    }
    expect(isAlphaVersion("0.1.25-alpha.3.1")).toBe(false);
    expect(isAlphaVersion("0.1.25-alpha.3+sha")).toBe(false);
  });
});

describe("fork versions", () => {
  it("reads the upstream version and the fork counter", () => {
    expect(parseForkVersion("0.8.16-fork.2")).toEqual({
      upstream: "0.8.16",
      counter: 2,
      channel: "stable",
    });
    expect(parseForkVersion("0.8.16-alpha.5.fork.3")).toEqual({
      upstream: "0.8.16",
      counter: 3,
      channel: "alpha",
    });
  });

  it("refuses what is not a fork version, including every upstream-looking number", () => {
    for (const version of [
      "0.8.16",
      "0.8.16-alpha.5",
      "0.8.16-fork",
      "0.8.16-fork.0",
      "0.8.16-fork.01",
      "0.8.16-fork.2.1",
      "0.8.16-fork.2+sha",
      "0.8.16-alpha.5.fork",
      "0.8.14-alpha.113-1",
    ]) {
      expect(isForkVersion(version)).toBe(false);
    }
  });

  // The fork's owner asked that a build be named by upstream's version and its own date and
  // 24-hour time, year first, such as 0.8.19+20261218.1430.
  it("reads the upstream version and the build's date and time", () => {
    expect(parseForkVersion("0.8.19+20261218.1430")).toEqual({
      upstream: "0.8.19",
      stamp: "20261218.1430",
      channel: "stable",
    });
    expect(parseForkVersion("0.8.19-alpha.5+20261218.0005")).toEqual({
      upstream: "0.8.19",
      stamp: "20261218.0005",
      channel: "alpha",
    });
    expect(isStableVersion("0.8.19+20261218.1430")).toBe(true);
    expect(isAlphaVersion("0.8.19+20261218.1430")).toBe(false);
    expect(isAlphaVersion("0.8.19-alpha.5+20261218.1430")).toBe(true);
    expect(isStableVersion("0.8.19-alpha.5+20261218.1430")).toBe(false);
  });

  it("refuses build metadata that is no date and 24-hour time", () => {
    for (const version of [
      "0.8.19+20261218",
      "0.8.19+20261218.143",
      "0.8.19+20261318.1430",
      "0.8.19+20261200.1430",
      "0.8.19+20261218.2430",
      "0.8.19+20261218.1460",
      "0.8.19+20261218.1430.4df0843cc",
      "0.8.19+1218.1430",
      "0.8.19-fork.2+20261218.1430",
      "0.8.19-alpha+20261218.1430",
      "0.8.19-beta.5+20261218.1430",
    ]) {
      expect(isForkVersion(version), version).toBe(false);
      expect(isStableVersion(version), version).toBe(false);
      expect(isAlphaVersion(version), version).toBe(false);
    }
  });

  it("keeps a fork's stable and alpha in their channels", () => {
    expect(isStableVersion("0.8.16-fork.2")).toBe(true);
    expect(isAlphaVersion("0.8.16-fork.2")).toBe(false);
    expect(isAlphaVersion("0.8.16-alpha.5.fork.2")).toBe(true);
    expect(isStableVersion("0.8.16-alpha.5.fork.2")).toBe(false);
  });

  it("orders a fork's builds by counter, and never as the upstream release of the same core", () => {
    expect(isNewerVersion("0.8.16-fork.10", "0.8.16-fork.9")).toBe(true);
    expect(isNewerVersion("0.8.17-fork.1", "0.8.16-fork.9")).toBe(true);
    expect(isNewerVersion("0.8.16-alpha.5.fork.2", "0.8.16-alpha.5.fork.1")).toBe(true);
    expect(isNewerVersion("0.8.16-fork.1", "0.8.16-alpha.5.fork.9")).toBe(true);
    // The fork build sorts below upstream's own release of its core: an upstream
    // number never reads as the fork's update, nor the fork's as upstream's.
    expect(isNewerVersion("0.8.16", "0.8.16-fork.1")).toBe(true);
  });

  it("orders stamped builds by upstream version, then by when they were built", () => {
    const oldestFirst = [
      "0.8.18-alpha.5+20261220.0900",
      // A build named before names carried the time, then every stamped build of that version.
      "0.8.18-fork.12",
      "0.8.18",
      "0.8.18+20261217.2359",
      "0.8.18+20261218.0001",
      "0.8.18+20261218.1430",
      "0.8.18+20270101.0000",
      "0.8.19+20261218.0900",
      "0.8.20",
    ];
    for (const [index, older] of oldestFirst.entries()) {
      expect(compareSemver(older, older)).toBe(0);
      for (const newer of oldestFirst.slice(index + 1)) {
        expect(isNewerVersion(newer, older), `${newer} over ${older}`).toBe(true);
        expect(isNewerVersion(older, newer), `${older} over ${newer}`).toBe(false);
      }
    }
  });

  it("lets build metadata that is no build time change nothing", () => {
    expect(compareSemver("0.8.19+sha.4df0843", "0.8.19")).toBe(0);
    expect(compareSemver("0.8.19+20261399.0000", "0.8.19+b")).toBe(0);
  });
});
