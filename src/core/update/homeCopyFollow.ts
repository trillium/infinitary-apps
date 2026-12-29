import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AppFollowResult } from "@shared/appFollow";
import * as m from "@shared/i18n/messages.generated.ts";
import type { UpdateInstallResult } from "@shared/update";
import { UPDATE_LATER } from "@shared/updateWords";
import { cannotFollow, type UpdateChecker } from "./updateChecker";
import type { UpdateSaving } from "./updateWork";

/**
 * A fork build follows its home's version from the home's own copy
 * (docs/view.md, "A fork build follows the home's own copy"). The release
 * feed never holds a fork version and a fork build's updates are off, so
 * `follow` fetches the copy the home keeps over the connection, unpacks it
 * beside this app's data, and refuses it unless it is the version asked for
 * and signed by the identity that signs this copy. `installFollowed` then
 * replaces this app by renaming once it has quit, and the caller's steps
 * (getting, waiting, restarting) are `AppFollowsHome`'s own.
 */

/** What a signed bundle says of who signed it. */
export type BundleSigning = {
  /** The signing identity, as the chain of authorities `codesign` reports; null when ad hoc or unsigned. */
  identity: string | null;
  /** Whether the bundle's seal and files are whole (`codesign --verify --deep --strict`). */
  whole: boolean;
};

export type HomeCopyOptions = {
  /** This app's own bundle (`/Applications/Infinitary.app`); absent for a run that is no bundle. */
  bundle: string | undefined;
  /** Where the copy is unpacked and the replaced bundle kept: a folder of this app's data. */
  dataDir: string;
  saving: UpdateSaving;
  /** Gets the home's own bundle into `into`, a folder that exists; rejects when it did not come whole. */
  fetch: (into: string, signal: AbortSignal) => Promise<void>;
  signing: (bundle: string) => Promise<BundleSigning>;
  versionOf: (bundle: string) => Promise<string>;
  /** Whether the folder holding this bundle lets it be renamed. */
  replaceable: (bundle: string) => boolean;
  /**
   * Starts, outside this app, the swap of `bundle` for `staged` once this app
   * has quit, keeping the replaced one at `previous`, then opens the new one.
   */
  swap: (swap: { bundle: string; staged: string; previous: string }) => void;
  /** Quits this app. */
  quit: () => void;
  now?: () => number;
};

const FOLDER = "followed-copy";
/** Where the replaced bundles are kept, and a marker per version the swap was started for. */
const KEPT = "previous";
const TRIED = "tried";

const safe = (text: string) => text.replace(/[^\w.+-]/g, "_");

/**
 * Every first mate kept on this computer has its own view and so its own route over the one
 * followed-copy folder. A route's unpacked copy, and one whose swap started, are not another
 * route's to remove, so the versions each holds are kept per folder, never per route.
 */
type Held = { version: string; folder: string; swapping: boolean };
const held = new Map<string, Map<object, Held>>();
let routes = 0;

function hold(root: string, route: object, entry: Held | null) {
  const mine = held.get(root) ?? new Map();
  held.set(root, mine);
  if (entry) mine.set(route, entry);
  else if (!mine.get(route)?.swapping) mine.delete(route);
}

/** Removes every unpacked copy under `root` that no route holds; the replaced bundles and markers stay. */
function clearCopies(root: string): void {
  if (!existsSync(root)) return;
  const keep = new Set([...(held.get(root)?.values() ?? [])].map((entry) => entry.folder));
  for (const name of readdirSync(root))
    if (name !== KEPT && name !== TRIED && !keep.has(name))
      rmSync(join(root, name), { recursive: true, force: true });
}

/** The staged `.app` in a folder the home's archive was unpacked into. */
function stagedBundle(folder: string): string | undefined {
  if (!existsSync(folder)) return undefined;
  const found = readdirSync(folder).filter((name) => name.endsWith(".app"));
  return found.length === 1 ? join(folder, found[0] as string) : undefined;
}

/**
 * Lays the home-copy route over the updater of a fork build, whose updates
 * are off: only such a build is given these options, so its own follow, which
 * can only answer that it cannot, is replaced.
 */
export function followHomeCopy(base: UpdateChecker, options: HomeCopyOptions): UpdateChecker {
  const root = join(options.dataDir, FOLDER);
  let followed: { version: string; staged: string } | undefined;
  let busy = false;
  const route = {};
  // Its own folder under the version's name: another route following the same version must not unpack over this route's checked copy.
  routes += 1;
  const mark = String(routes);
  let fetching: AbortController | undefined;

  const follow = async (version: string): Promise<AppFollowResult> => {
    const { bundle } = options;
    if (!bundle) return cannotFollow("installation");
    if (!options.replaceable(bundle))
      return cannotFollow("installation", m.updateHomeCopyNotWritable({ folder: dirname(bundle) }));
    if (busy) return { ok: false, failed: m.updateAlreadyInstalling() };
    // The swap for this version was started and this copy is still older: it did not take.
    if (
      existsSync(join(root, TRIED, safe(version))) &&
      (await options.versionOf(bundle)) !== version
    )
      return { ok: false, failed: m.updateHomeCopyNotSwapped({ version }), final: true };
    // A copy already unpacked and checked is ready again with nothing fetched.
    if (followed?.version === version && existsSync(followed.staged)) return { ok: true };
    followed = undefined;
    hold(root, route, null);
    busy = true;
    const controller = new AbortController();
    fetching = controller;
    try {
      const name = `${safe(version)}.${mark}`;
      const folder = join(root, name);
      hold(root, route, { version, folder: name, swapping: false });
      clearCopies(root);
      mkdirSync(folder, { recursive: true });
      // A copy that is not taken is not kept: 1.3 GB each, and never installed.
      let kept = false;
      try {
        return await check(folder, bundle, version, controller.signal, () => (kept = true));
      } finally {
        if (!kept) {
          hold(root, route, null);
          clearCopies(root);
        }
      }
    } finally {
      busy = false;
      if (fetching === controller) fetching = undefined;
    }
  };

  const check = async (
    folder: string,
    bundle: string,
    version: string,
    signal: AbortSignal,
    keep: () => void,
  ): Promise<AppFollowResult> => {
    try {
      await options.fetch(folder, signal);
    } catch (caught) {
      const refused = (caught as { refused?: unknown }).refused;
      // A home that will not send itself, or from before a view could ask, is said as it is.
      if (typeof refused === "string")
        return cannotFollow("installation", (caught as Error).message);
      return { ok: false, failed: m.updateHomeCopyNotWhole() };
    }
    const staged = stagedBundle(folder);
    if (!staged) return { ok: false, failed: m.updateHomeCopyNotWhole() };
    const [own, theirs, found] = await Promise.all([
      options.signing(bundle),
      options.signing(staged),
      options.versionOf(staged),
    ]);
    if (!theirs.whole) return { ok: false, failed: m.updateHomeCopyNotWhole(), final: true };
    if (!own.identity || !theirs.identity)
      return { ok: false, failed: m.updateHomeCopyNoIdentity(), final: true };
    if (own.identity !== theirs.identity)
      return {
        ok: false,
        failed: m.updateHomeCopyOtherIdentity({ theirs: theirs.identity, mine: own.identity }),
        final: true,
      };
    if (found !== version)
      return {
        ok: false,
        failed: m.updateHomeCopyOtherVersion({ found, wanted: version }),
        final: true,
      };
    followed = { version, staged };
    keep();
    return { ok: true };
  };

  const installFollowed = async (
    version: string,
    stillWanted: () => boolean,
  ): Promise<UpdateInstallResult> => {
    const wanted = followed;
    const { bundle } = options;
    // A version this route did not get is the base copy's own to install, if it can.
    if (!wanted)
      return base.installFollowed
        ? base.installFollowed(version, stillWanted)
        : { ok: false, problem: m.updateNotFollowed() };
    if (wanted.version !== version || !bundle) return { ok: false, problem: m.updateNotFollowed() };
    // Something outside this route, such as a disk cleanup, may have removed it; a swap with nothing to rename would put the old app back.
    if (!existsSync(wanted.staged)) {
      followed = undefined;
      hold(root, route, null);
      return { ok: false, problem: m.updateNotFollowed() };
    }
    if (busy) return { ok: false, problem: m.updateAlreadyInstalling() };
    busy = true;
    try {
      const saved = await options.saving.save();
      if (!saved || !stillWanted()) {
        if (saved) options.saving.release();
        return { ok: false, later: true, problem: UPDATE_LATER };
      }
      try {
        const previous = join(
          root,
          KEPT,
          `${safe(await options.versionOf(bundle).catch(() => "app"))}-${(options.now ?? Date.now)()}.app`,
        );
        mkdirSync(dirname(previous), { recursive: true });
        // Written before the app quits, so a swap that did not take is known when it opens again.
        mkdirSync(join(root, TRIED), { recursive: true });
        writeFileSync(join(root, TRIED, safe(version)), "");
        hold(root, route, { version, folder: `${safe(version)}.${mark}`, swapping: true });
        options.swap({ bundle, staged: wanted.staged, previous });
      } catch {
        hold(root, route, { version, folder: `${safe(version)}.${mark}`, swapping: false });
        options.saving.release();
        return { ok: false, problem: m.updateHomeCopyNoStart() };
      }
      options.quit();
      return { ok: true };
    } finally {
      busy = false;
    }
  };

  return {
    ...base,
    follow,
    installFollowed,
    unfollow: () => {
      fetching?.abort();
      followed = undefined;
      hold(root, route, null);
      if (!busy) clearCopies(root);
      base.unfollow?.();
    },
  };
}
