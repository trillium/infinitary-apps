import { mkdirSync } from "node:fs";
import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import type { UpdateStatus } from "@shared/update";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type BundleSigning, followHomeCopy, type HomeCopyOptions } from "./homeCopyFollow";
import { cannotFollow, type UpdateChecker } from "./updateChecker";
import { createUpdateSaving } from "./updateWork";

// FORK-159's part view-follows-home: a fork build's app open on another computer follows a newer
// fork home from the home's own copy, "check that its code signature names the same signing
// identity as the running copy", and "A signature mismatch refuses and reports failed".

const HOME_VERSION = "0.8.20-alpha.21";
const MINE = "Authority=Infinitary Local Signing";

const status: UpdateStatus = {
  currentVersion: "0.8.14-alpha.113-1",
  channel: "alpha",
  latestVersion: null,
  updateAvailable: false,
  releaseUrl: null,
  upgradeCommand: "",
  off: true,
};

function route(
  options: {
    staged?: { identity: string | null; whole?: boolean; version?: string };
    fetchFails?: Error;
    writable?: boolean;
  } = {},
) {
  const dir = scratchDir("home-copy-follow-");
  const bundle = join(dir, "Applications", "Infinitary.app");
  mkdirSync(bundle, { recursive: true });
  const staged = options.staged ?? { identity: MINE };
  const swaps: { bundle: string; staged: string; previous: string }[] = [];
  const signings = new Map<string, BundleSigning>();
  const fetch = vi.fn<HomeCopyOptions["fetch"]>(async (into) => {
    if (options.fetchFails) throw options.fetchFails;
    mkdirSync(join(into, "Infinitary.app"), { recursive: true });
    signings.set(join(into, "Infinitary.app"), {
      identity: staged.identity,
      whole: staged.whole ?? true,
    });
  });
  const base: UpdateChecker = {
    getStatus: async () => status,
    checkNow: async () => status,
    openReleasePage: async () => {},
    install: async () => ({ ok: false, problem: "off" }),
    follow: async () => cannotFollow("installation"),
  };
  const quit = vi.fn();
  let saved = true;
  const checker = followHomeCopy(base, {
    bundle,
    dataDir: join(dir, "data"),
    saving: {
      ...createUpdateSaving(undefined),
      save: async () => saved,
      release: vi.fn(),
    },
    fetch,
    signing: async (path) =>
      path === bundle ? { identity: MINE, whole: true } : (signings.get(path) as BundleSigning),
    versionOf: async (path) =>
      path === bundle ? status.currentVersion : (staged.version ?? HOME_VERSION),
    replaceable: () => options.writable ?? true,
    swap: (swap) => swaps.push(swap),
    quit,
    now: () => 1_000,
  });
  return {
    checker,
    fetch,
    swaps,
    quit,
    bundle,
    dir,
    saveFails: () => {
      saved = false;
    },
  };
}

describe("a fork build following its home's own copy", () => {
  it("unpacks the home's copy, checks it, and replaces this app by a swap once the app quits", async () => {
    const r = route();
    expect(await r.checker.follow?.(HOME_VERSION)).toEqual({ ok: true });
    expect(r.fetch).toHaveBeenCalledTimes(1);
    expect(await r.checker.installFollowed?.(HOME_VERSION, () => true)).toEqual({ ok: true });
    expect(r.swaps).toEqual([
      {
        bundle: r.bundle,
        staged: join(r.dir, "data", "followed-copy", HOME_VERSION, "Infinitary.app"),
        previous: join(r.dir, "data", "followed-copy", "previous", "0.8.14-alpha.113-1-1000.app"),
      },
    ]);
    expect(r.quit).toHaveBeenCalledTimes(1);
  });

  it("refuses a copy signed by another identity as failed, with its words, and fetches nothing twice", async () => {
    const r = route({ staged: { identity: "Authority=Developer ID Application: Someone" } });
    expect(await r.checker.follow?.(HOME_VERSION)).toEqual({
      ok: false,
      final: true,
      failed: m.updateHomeCopyOtherIdentity({
        theirs: "Authority=Developer ID Application: Someone",
        mine: MINE,
      }),
    });
    expect(await r.checker.installFollowed?.(HOME_VERSION, () => true)).toEqual({
      ok: false,
      problem: m.updateNotFollowed(),
    });
    expect(r.swaps).toEqual([]);
    expect(r.quit).not.toHaveBeenCalled();
  });

  it("refuses an ad-hoc signed copy and one whose seal is broken", async () => {
    expect(await route({ staged: { identity: null } }).checker.follow?.(HOME_VERSION)).toEqual({
      ok: false,
      final: true,
      failed: m.updateHomeCopyNoIdentity(),
    });
    expect(
      await route({ staged: { identity: MINE, whole: false } }).checker.follow?.(HOME_VERSION),
    ).toEqual({ ok: false, final: true, failed: m.updateHomeCopyNotWhole() });
  });

  it("refuses a copy that is not the version the home said", async () => {
    const r = route({ staged: { identity: MINE, version: "0.8.19-alpha.3" } });
    expect(await r.checker.follow?.(HOME_VERSION)).toEqual({
      ok: false,
      final: true,
      failed: m.updateHomeCopyOtherVersion({ found: "0.8.19-alpha.3", wanted: HOME_VERSION }),
    });
  });

  it("says a home that will not send itself as it is, and a cut copy as failed to try again", async () => {
    const refused = Object.assign(new Error("This copy of Infinitary cannot send itself."), {
      refused: "none",
    });
    expect(await route({ fetchFails: refused }).checker.follow?.(HOME_VERSION)).toEqual({
      ok: false,
      reason: "installation",
      problem: "This copy of Infinitary cannot send itself.",
    });
    expect(
      await route({ fetchFails: new Error("socket hang up") }).checker.follow?.(HOME_VERSION),
    ).toEqual({ ok: false, failed: m.updateHomeCopyNotWhole() });
  });

  it("cannot follow where the folder holding this app lets nothing be renamed", async () => {
    const r = route({ writable: false });
    expect(await r.checker.follow?.(HOME_VERSION)).toMatchObject({
      ok: false,
      reason: "installation",
    });
    expect(r.fetch).not.toHaveBeenCalled();
  });

  it("keeps the app running and waiting when someone came back after the work was saved", async () => {
    const r = route();
    await r.checker.follow?.(HOME_VERSION);
    expect(await r.checker.installFollowed?.(HOME_VERSION, () => false)).toMatchObject({
      ok: false,
      later: true,
    });
    expect(r.swaps).toEqual([]);
    expect(r.quit).not.toHaveBeenCalled();
    // The copy is still ready: the next try installs it with nothing fetched again.
    expect(await r.checker.follow?.(HOME_VERSION)).toEqual({ ok: true });
    expect(r.fetch).toHaveBeenCalledTimes(1);
    expect(await r.checker.installFollowed?.(HOME_VERSION, () => true)).toEqual({ ok: true });
  });
});
