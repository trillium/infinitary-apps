import type { PushChannel } from "@shared/ipc";
import type { AboutPanelOptionsOptions } from "electron";
import { expect, it } from "vitest";
import { followAboutVersion } from "./fork_aboutVersion";

/**
 * The fork's owner asked that About Infinitary "list the version we have made, not the app version
 * from upstream". The panel itself is macOS's own: these hold what it is told to show, where
 * nothing said leaves it the bundle's upstream number.
 */
const FULL = { applicationVersion: "0.8.24+20270101.1032", version: "" };
const BUNDLE = {};

/** A window on a first mate whose switch reads as `switchOn` does, with the panel's words as last set. */
function windowOn(switchOn: () => Promise<boolean>) {
  const seen: { panel?: AboutPanelOptionsOptions } = {};
  const looks = new Set<() => void>();
  const pushes = new Set<(channel: PushChannel) => void>();
  const follow = <L>(listeners: Set<L>) => {
    return (listener: L) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    };
  };
  followAboutVersion(
    { dispatch: switchOn, preferences: { subscribe: follow(looks) } },
    follow(pushes),
    {
      getVersion: () => "0.8.24+20270101.1032",
      setAboutPanelOptions: (options) => {
        seen.panel = options;
      },
    },
  );
  return {
    seen,
    push: (channel: PushChannel) => pushes.forEach((listener) => void listener(channel)),
    look: () => looks.forEach((listener) => void listener()),
  };
}

it("shows the build's full version before the switch is read, and where a first mate has no switch", async () => {
  let refuse: (error: Error) => void = () => {};
  const older = windowOn(() => new Promise((_, reject) => (refuse = reject)));
  expect(older.seen.panel).toEqual(FULL);
  refuse(new Error("Unknown channel"));
  await Promise.resolve();
  expect(older.seen.panel).toEqual(FULL);
});

it.each([
  ["the switch is pressed", "inf:settings:about-build-version"],
  ["the link to the first mate changes", "inf:devices:this-mac"],
] as const)("reads the switch again when %s", async (_when, channel) => {
  let on = false;
  const about = windowOn(async () => on);
  await expect.poll(() => about.seen.panel).toEqual(BUNDLE);
  on = true;
  about.push("inf:cards");
  about.push(channel);
  await expect.poll(() => about.seen.panel).toEqual(FULL);
});

it("follows the first mate the window shows", async () => {
  let on = true;
  const about = windowOn(async () => on);
  await expect.poll(() => about.seen.panel).toEqual(FULL);
  on = false;
  about.look();
  await expect.poll(() => about.seen.panel).toEqual(BUNDLE);
});
