import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HomeCopyOptions } from "@core/update/homeCopyFollow";
import {
  bundleSigning,
  bundleVersion,
  folderLetsReplace,
  startSwap,
} from "@core/update/homeCopyMac";
import { settingFrom } from "@shared/envSettings";

/** What the view's options hold for following the home from its own copy. */
export type ViewHomeCopy = Omit<HomeCopyOptions, "fetch" | "saving"> &
  Partial<Pick<HomeCopyOptions, "fetch">>;

/** The `.app` folder a program's path lies in, or undefined for a run from source. */
export function bundleOf(executable: string): string | undefined {
  const at = executable.indexOf(".app/");
  return at === -1 ? undefined : executable.slice(0, at + 4);
}

/**
 * The setting that switches the route off, on by default (the fork's standing
 * direction on features): `INFINITARY_FOLLOW_HOME_COPY=off`, or a file named
 * `follow-home-copy-off` in this app's data folder, which the first mate can write.
 */
export function followHomeCopyOff(
  env: Readonly<Record<string, string | undefined>>,
  dataDir: string,
): boolean {
  const value = settingFrom(env, "FOLLOW_HOME_COPY")?.trim().toLowerCase();
  return (
    value === "off" ||
    value === "0" ||
    value === "false" ||
    existsSync(join(dataDir, "follow-home-copy-off"))
  );
}

/**
 * How a fork build open as a view follows its home from the home's own copy:
 * a packaged Mac copy whose updates are off (docs/view.md, "A fork build
 * follows the home's own copy"). Never a copy whose updates are on, which
 * follows the release feed.
 */
export function homeCopyFor(input: {
  env: Readonly<Record<string, string | undefined>>;
  packaged: boolean;
  updatesOff: boolean;
  platform: string;
  executable: string;
  dataDir: string;
  quit: () => void;
}): ViewHomeCopy | undefined {
  const { env, packaged, dataDir } = input;
  if (followHomeCopyOff(env, dataDir)) return undefined;
  if (!packaged) return standIn(env, dataDir);
  if (!input.updatesOff || input.platform !== "darwin") return undefined;
  return {
    bundle: bundleOf(input.executable),
    dataDir,
    signing: bundleSigning,
    versionOf: bundleVersion,
    replaceable: folderLetsReplace,
    swap: (swap) => startSwap(swap),
    quit: input.quit,
  };
}

/**
 * A development or test run stands in a fork build that follows its home
 * (`INFINITARY_HOME_COPY_STAND_IN`, the file each version that reached the
 * replacing is written to, one a line; tests/e2e/app-follows-home.spec.ts).
 * The copy it "fetches" names `INFINITARY_HOME_COPY_STAND_IN_VERSION` and is signed by
 * `INFINITARY_HOME_COPY_STAND_IN_IDENTITY`; this app is signed by
 * `Stand-in identity`. Nothing is replaced and nothing quits, so the real
 * follow, the save and every request around them run as a release's would.
 * A packaged build never reads these.
 */
function standIn(
  env: Readonly<Record<string, string | undefined>>,
  dataDir: string,
): ViewHomeCopy | undefined {
  const installs = settingFrom(env, "HOME_COPY_STAND_IN")?.trim();
  if (!installs) return undefined;
  const own = join(dataDir, "stand-in", "Infinitary.app");
  const write = (bundle: string, version: string, identity: string) => {
    mkdirSync(bundle, { recursive: true });
    writeFileSync(join(bundle, "version"), version);
    writeFileSync(join(bundle, "identity"), identity);
  };
  const read = (bundle: string, name: string) => readFileSync(join(bundle, name), "utf8");
  // i18n-exempt: a stand-in signing identity compared as text, never shown
  write(own, settingFrom(env, "UPDATE_CURRENT_VERSION") ?? "0.0.1", "Stand-in identity");
  return {
    bundle: own,
    dataDir,
    fetch: async (into) => {
      write(
        join(into, "Infinitary.app"),
        settingFrom(env, "HOME_COPY_STAND_IN_VERSION") ?? "0.0.0",
        // i18n-exempt: a stand-in signing identity compared as text, never shown
        settingFrom(env, "HOME_COPY_STAND_IN_IDENTITY") ?? "Stand-in identity",
      );
    },
    signing: async (bundle) => ({ whole: true, identity: read(bundle, "identity") }),
    versionOf: async (bundle) => read(bundle, "version"),
    replaceable: () => true,
    swap: ({ staged }) => appendFileSync(installs, `${read(staged, "version")}\n`),
    quit: () => {},
  };
}
