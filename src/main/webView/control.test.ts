import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { createWebViewControl } from "./control";
import { TailnetName } from "./tailnetName";
import type { WebView } from "./webView";

function fakeWeb(
  setting: string,
): WebView & { closed: boolean; setting: string; droppedKeyless?: number } {
  const web = {
    setting,
    closed: false,
    droppedKeyless: undefined as number | undefined,
    addresses: ["127.0.0.1:47624", "100.101.102.103:47624"],
    links: ["http://127.0.0.1:47624/#token=a", "http://100.101.102.103:47624/#token=a"],
    phoneLink: "http://100.101.102.103:47624/#token=a",
    token: "a",
    reach: "watch" as const,
    clientLogs: () => [],
    activePage: () => undefined,
    dropKeyless() {
      web.droppedKeyless = (web.droppedKeyless ?? 0) + 1;
    },
    async close() {
      web.closed = true;
    },
  };
  return web;
}

/** The name this computer's resolver gives the tailnet address above. */
const tailnetName = () =>
  new TailnetName({
    nameOf: async () => "desk.tail1234.ts.net",
    addressesOf: async () => ["100.101.102.103"],
    now: () => 0,
  });

function make(launchSetting?: string, fail?: string) {
  const file = join(scratchDir("web-view-control-"), "web-view.json");
  const started: ReturnType<typeof fakeWeb>[] = [];
  const control = createWebViewControl({
    file,
    launchSetting,
    tailnetName: tailnetName(),
    start: async (setting) => {
      if (fail) throw new Error(fail);
      const web = fakeWeb(setting);
      started.push(web);
      return web;
    },
  });
  return { file, started, control };
}

describe("the web view's switch", () => {
  it("starts off, with nothing listening and no links", async () => {
    const { control, started } = make();
    await control.open();
    expect(started).toHaveLength(0);
    expect(control.state()).toMatchObject({ on: false, saved: false, links: [], phoneLink: null });
  });

  it("turns on while the app runs, on every tailnet address, and saves the choice", async () => {
    const { control, started, file } = make();
    const state = await control.set(true);
    expect(started.map((web) => web.setting)).toEqual(["tailnet"]);
    expect(state).toMatchObject({ on: true, saved: true, problem: null });
    expect(state.links).toHaveLength(2);
    expect(state.phoneLink).toMatch(/^http:\/\/100\./);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ on: true, keyless: true });
  });

  it("turns off while the app runs, closing the run, and saves the choice", async () => {
    const { control, started, file } = make();
    await control.set(true);
    const state = await control.set(false);
    expect(started[0]?.closed).toBe(true);
    expect(state).toMatchObject({ on: false, saved: false, links: [] });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ on: false, keyless: true });
  });

  it("makes new links on each start", async () => {
    const { control, started } = make();
    await control.set(true);
    await control.set(false);
    await control.set(true);
    expect(started).toHaveLength(2);
  });

  it("does not start twice when asked on twice", async () => {
    const { control, started } = make();
    await Promise.all([control.set(true), control.set(true)]);
    expect(started).toHaveLength(1);
  });

  it("opens at launch when the saved switch is on", async () => {
    const { control, started, file } = make();
    writeFileSync(file, JSON.stringify({ on: true }));
    const again = createWebViewControl({
      file,
      launchSetting: undefined,
      tailnetName: tailnetName(),
      start: async (setting) => {
        const web = fakeWeb(setting);
        started.push(web);
        return web;
      },
    });
    await again.open();
    expect(started).toHaveLength(1);
    expect(again.state().on).toBe(true);
    expect(control.state().on).toBe(false);
  });

  it("keeps INFINITARY_WEB_VIEW working: it starts the run with its own setting, off or not", async () => {
    const { control, started, file } = make("100.101.102.103");
    await control.open();
    expect(started.map((web) => web.setting)).toEqual(["100.101.102.103"]);
    expect(control.state()).toMatchObject({ on: true, fromLaunch: true, saved: false });
    await control.set(false);
    await control.set(true);
    expect(started.map((web) => web.setting)).toEqual(["100.101.102.103", "100.101.102.103"]);
    expect(existsSync(file)).toBe(true);
  });

  // Intent: the captain opens the log at desk:47624/log, and a browser keeps its link for the address it was first handed.
  it("gives the log page's address its short name at the first ask after a launch, and none while off", async () => {
    const { control } = make("tailnet");
    expect(control.logPage()).toBeNull();
    await control.open();
    await new Promise((looked) => setImmediate(looked));
    expect(control.logPage()).toBe("desk:47624");
    await control.close();
    expect(control.logPage()).toBeNull();
  });

  it("says why it did not start and leaves the switch off", async () => {
    const { control, file } = make(undefined, "100.1.1.1 does not belong to this Mac right now.");
    const state = await control.set(true);
    expect(state).toMatchObject({ on: false, saved: false });
    expect(state.problem).toMatch(/does not belong/);
    expect(existsSync(file)).toBe(false);
  });

  it("stops at quit without changing the saved choice", async () => {
    const { control, started, file } = make();
    await control.set(true);
    await control.close();
    expect(started[0]?.closed).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ on: true, keyless: true });
  });

  it("treats a file it cannot read as off", async () => {
    const { control, file } = make();
    writeFileSync(file, "not json");
    expect(control.state().saved).toBe(false);
  });
});

// Source: the captain's ask for a Settings switch on keyless tailnet devices, on by default; off, a keyless device is refused.
describe("the keyless switch under the web view", () => {
  it("starts on, and reads the saved choice at each ask once it is turned off", async () => {
    const file = join(scratchDir("web-view-control-"), "web-view.json");
    let keylessNow: (() => boolean) | undefined;
    const control = createWebViewControl({
      file,
      launchSetting: undefined,
      tailnetName: tailnetName(),
      start: async (setting, keyless) => {
        keylessNow = keyless;
        return fakeWeb(setting);
      },
    });
    expect(control.state()).toMatchObject({ keyless: true });
    await control.set(true);
    expect(keylessNow?.()).toBe(true);
    const state = await control.setKeyless(false);
    expect(state).toMatchObject({ on: true, keyless: false });
    expect(keylessNow?.()).toBe(false);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ on: true, keyless: false });
  });

  it("keeps the running web view and its links when it is turned off, since only the check changes", async () => {
    const file = join(scratchDir("web-view-control-"), "web-view.json");
    const started: ReturnType<typeof fakeWeb>[] = [];
    const control = createWebViewControl({
      file,
      launchSetting: undefined,
      tailnetName: tailnetName(),
      start: async (setting) => {
        const web = fakeWeb(setting);
        started.push(web);
        return web;
      },
    });
    await control.set(true);
    const before = control.state().links;
    await control.setKeyless(false);
    expect(started).toHaveLength(1);
    expect(started[0]?.closed).toBe(false);
    expect(control.state().links).toEqual(before);
  });

  it("drops the pages let in with no key at once when it is turned off", async () => {
    const file = join(scratchDir("web-view-control-"), "web-view.json");
    const started: ReturnType<typeof fakeWeb>[] = [];
    const control = createWebViewControl({
      file,
      launchSetting: undefined,
      tailnetName: tailnetName(),
      start: async (setting) => {
        const web = fakeWeb(setting);
        started.push(web);
        return web;
      },
    });
    await control.set(true);
    await control.setKeyless(true);
    expect(started[0]?.droppedKeyless).toBeUndefined();
    await control.setKeyless(false);
    expect(started[0]?.droppedKeyless).toBe(1);
  });

  it("reads a file that cannot be read as off, keyless devices too", async () => {
    const file = join(scratchDir("web-view-control-"), "web-view.json");
    mkdirSync(file);
    const control = createWebViewControl({
      file,
      launchSetting: undefined,
      tailnetName: tailnetName(),
      start: async (setting) => fakeWeb(setting),
    });
    expect(control.state()).toMatchObject({ on: false, keyless: false });
  });

  it("reads a file that cannot be parsed as off, keyless devices too", async () => {
    const file = join(scratchDir("web-view-control-"), "web-view.json");
    writeFileSync(file, "{ not json");
    const control = createWebViewControl({
      file,
      launchSetting: undefined,
      tailnetName: tailnetName(),
      start: async (setting) => fakeWeb(setting),
    });
    expect(control.state()).toMatchObject({ on: false, keyless: false });
  });

  it("reads a file from before the switch as on", async () => {
    const file = join(scratchDir("web-view-control-"), "web-view.json");
    writeFileSync(file, JSON.stringify({ on: false }));
    const control = createWebViewControl({
      file,
      launchSetting: undefined,
      tailnetName: tailnetName(),
      start: async (setting) => fakeWeb(setting),
    });
    expect(control.state()).toMatchObject({ keyless: true });
  });
});
