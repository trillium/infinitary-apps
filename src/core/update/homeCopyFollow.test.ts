import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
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
const MINE =
  'identifier "com.getinfinitary.infinitary.dev" and certificate leaf = H"fcc600c2b387a6bef455687b68d4c39dc3a9143c"';

// Another Mac's certificate of the same name: the requirement differs by the leaf hash only.
const OTHER_MAC =
  'identifier "com.getinfinitary.infinitary.dev" and certificate leaf = H"0123456789abcdef0123456789abcdef01234567"';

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
    dir?: string;
  } = {},
) {
  const dir = options.dir ?? scratchDir("home-copy-follow-");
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
        staged: expect.stringContaining(join(r.dir, "data", "followed-copy", HOME_VERSION)),
        previous: join(r.dir, "data", "followed-copy", "previous", "0.8.14-alpha.113-1-1000.app"),
      },
    ]);
    expect(r.quit).toHaveBeenCalledTimes(1);
  });

  it("refuses a copy signed by another identity as failed, with its words, and fetches nothing twice", async () => {
    const r = route({ staged: { identity: OTHER_MAC } });
    expect(await r.checker.follow?.(HOME_VERSION)).toEqual({
      ok: false,
      final: true,
      failed: m.updateHomeCopyOtherIdentity({
        theirs: OTHER_MAC,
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

  it("removes a copy it refused, so no 1.3 GB copy that is never installed stays on disk", async () => {
    const r = route({ staged: { identity: OTHER_MAC } });
    await r.checker.follow?.(HOME_VERSION);
    expect(existsSync(join(r.dir, "data", "followed-copy", HOME_VERSION))).toBe(false);
  });

  it("stops trying a version whose swap was started and left this app the older one", async () => {
    const r = route();
    await r.checker.follow?.(HOME_VERSION);
    await r.checker.installFollowed?.(HOME_VERSION, () => true);
    // The app opened again as the same older version: the rename did not take.
    expect(await r.checker.follow?.(HOME_VERSION)).toEqual({
      ok: false,
      final: true,
      failed: m.updateHomeCopyNotSwapped({ version: HOME_VERSION }),
    });
    expect(r.fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the unpacked copy for the swap when quitting unfollows the view", async () => {
    const r = route();
    await r.checker.follow?.(HOME_VERSION);
    await r.checker.installFollowed?.(HOME_VERSION, () => true);
    // Quitting disposes the view, which unfollows, before the detached swap runs.
    r.checker.unfollow?.();
    expect(existsSync(r.swaps[0]?.staged as string)).toBe(true);
  });

  // Every kept first mate's view has its own route over one followed-copy folder.
  it("keeps one route's copy when another route on the folder unfollows or fetches", async () => {
    const dir = scratchDir("home-copy-follow-two-");
    const other = "0.8.20-alpha.22";
    const installing = route({ dir });
    const beside = route({ dir, staged: { identity: MINE, version: other } });
    await installing.checker.follow?.(HOME_VERSION);
    await installing.checker.installFollowed?.(HOME_VERSION, () => true);
    beside.checker.unfollow?.();
    expect(existsSync(installing.swaps[0]?.staged as string)).toBe(true);

    const third = "0.8.20-alpha.23";
    const waiting = route({ dir, staged: { identity: MINE, version: third } });
    await waiting.checker.follow?.(third);
    await beside.checker.follow?.(other);
    expect(await waiting.checker.installFollowed?.(third, () => true)).toEqual({ ok: true });
    expect(waiting.swaps).toHaveLength(1);
  });

  it("leaves a held copy as it is when another route follows the same version and its copy is refused", async () => {
    const dir = scratchDir("home-copy-follow-same-");
    const holder = route({ dir });
    const refused = route({ dir, staged: { identity: "0123456789abcdef" } });
    expect(await holder.checker.follow?.(HOME_VERSION)).toEqual({ ok: true });
    expect((await refused.checker.follow?.(HOME_VERSION))?.ok).toBe(false);
    expect(await holder.checker.installFollowed?.(HOME_VERSION, () => true)).toEqual({ ok: true });
    expect(holder.swaps).toHaveLength(1);
    // The holder's bundle is the one it checked: the other route unpacked elsewhere.
    expect(dirname(holder.swaps[0]?.staged as string)).not.toBe(refused.fetch.mock.calls[0]?.[0]);
  });

  it("starts no swap whose unpacked copy is gone", async () => {
    const r = route();
    await r.checker.follow?.(HOME_VERSION);
    rmSync(r.fetch.mock.calls[0]?.[0] as string, { recursive: true });
    expect(await r.checker.installFollowed?.(HOME_VERSION, () => true)).toEqual({
      ok: false,
      problem: m.updateNotFollowed(),
    });
    expect(r.swaps).toEqual([]);
  });
});
