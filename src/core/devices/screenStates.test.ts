import type { ScreenState } from "@shared/screenState";
import type { WindowAsk } from "@shared/windowAsks";
import { describe, expect, it } from "vitest";
import type { BrowserViewer } from "../browser/browserViews";
import { ViewWindows } from "../viewWindows";
import { type HomeBuild, screenStates } from "./screenStates";
import { Screens } from "./screens";

/**
 * FORK-1160, the captain's words: "a feature that firstmate primary can run to
 * get the application state of any head that is being run, get this exact
 * head infinitary is running so that it can debug easier". The real screen
 * record and window asks; the connections they travel over are stood in by
 * `liveToView`, and the hello facts by `running`.
 */

const MAC = "0123456789abcdef0123456789abcdef01234567";
const OLD = "89abcdef0123456789abcdef0123456789abcdef";
const MACBOOK = {
  id: "dev-macbook",
  name: "MacBook Pro",
  kind: "mac" as const,
  system: "macos" as const,
};
const OLDBOOK = { id: "dev-old", name: "Old iMac", kind: "mac" as const, system: "macos" as const };
const GONE = { id: "dev-gone", name: "Studio Mac", kind: "mac" as const, system: "macos" as const };
const IPHONE = {
  id: "dev-iphone",
  name: "Field iPhone",
  kind: "view" as const,
  system: "ios" as const,
};
const HOME: HomeBuild = { computer: "Office Mac mini", app: "0.8.20", commit: MAC, mutable: false };

const connection = (): BrowserViewer => ({ show: () => {}, onGone: () => {} });

const STATE = (screen: string): ScreenState => ({
  screen,
  build: { app: "0.8.20", commit: MAC, origin: "release" },
  window: { appWidth: 1440, appHeight: 900, focused: true, hidden: false, theme: "dark" },
  showing: {
    window: { view: "stage", center: "stack", shown: "card", cards: 3, listOpen: false },
    conversation: false,
    panels: [],
  },
  link: { state: "live", welcomes: 1, replaying: false, tooFarApart: false },
  errors: [],
});

type Window = { changes: string[]; answer?: (ask: WindowAsk) => unknown };

function firstMate(
  windows: Record<string, Window>,
  expire = false,
  options: {
    local?: {
      version: string | null;
      build?: { commit?: string; source?: true };
      changes: string[];
    };
  } = {},
) {
  const screens = new Screens({
    devices: () => [MACBOOK, OLDBOOK, GONE, IPHONE],
    homeName: () => "Office Mac mini",
    now: () => 1_797_000_000_000,
    send: () => {},
  });
  const asked: { deviceId: string; ask: WindowAsk }[] = [];
  const waits: number[] = [];
  const viewWindows: ViewWindows = new ViewWindows({
    liveToView: (deviceId, _channel, payload, change) => {
      const window = windows[deviceId];
      if (!window?.changes.includes(change)) return false;
      const ask = payload as WindowAsk;
      asked.push({ deviceId, ask });
      if (window.answer) {
        const answer = window.answer(ask);
        queueMicrotask(() =>
          viewWindows.answered(ask.id, answer, {
            kind: "captain",
            ...(deviceId === "local" ? {} : { view: deviceId }),
          }),
        );
      }
      return true;
    },
    wait: (ms, then) => {
      waits.push(ms);
      if (expire) queueMicrotask(then);
    },
  });
  const read = screenStates({
    screens,
    viewWindows,
    devices: () => [MACBOOK, OLDBOOK, GONE, IPHONE],
    ownName: () => "Office Mac mini",
    running: () => [
      {
        deviceId: "dev-macbook",
        role: "view",
        version: "0.8.20",
        build: { commit: MAC },
      },
      {
        deviceId: "dev-old",
        role: "view",
        version: "0.8.19",
        build: { commit: OLD },
      },
      { deviceId: "dev-iphone", role: "view", version: "1.0.3" },
    ],
    localHello: () => options.local,
    welcomedAt: (id) => (id === "dev-macbook" ? 1_796_999_000_000 : undefined),
    supports: (deviceId) => windows[deviceId]?.changes.includes("screen-state") ?? false,
    home: () => HOME,
    cardTitle: (id) => (id === "card-release" ? "Ship the release" : undefined),
  });
  return { screens, asked, waits, read: read["inf:screens:state"] };
}

describe("the first mate reads each head's build and state", () => {
  it("lists each head with its hello build, whether it is the home's build and its front card", async () => {
    const home = firstMate({ "dev-macbook": { changes: ["window-asks", "screen-state"] } });
    home.screens.shown(connection(), "dev-macbook", {
      screen: "window-macbook",
      card: "card-release",
      visible: true,
    });
    home.screens.shown(connection(), "dev-old", {
      screen: "window-old",
      card: null,
      visible: false,
    });
    const { home: self, screens } = await home.read();
    expect(self).toEqual({
      computer: "Office Mac mini",
      app: "0.8.20",
      commit: MAC,
      origin: "release",
    });
    expect(screens.find((row) => row.screen === "window-macbook")).toMatchObject({
      on: "MacBook Pro",
      kind: "window",
      reach: "live",
      build: { said: true, app: "0.8.20", commit: MAC, origin: "release", sameAsHome: true },
      card: { id: "card-release", title: "Ship the release" },
      onView: true,
      asks: true,
    });
    expect(screens.find((row) => row.screen === "window-old")).toMatchObject({
      build: { said: true, app: "0.8.19", commit: OLD, sameAsHome: false },
      card: null,
      onView: false,
      asks: false,
    });
    expect(home.asked).toEqual([]);
  });

  it("lists a page the web view serves as a web page, and a paired computer with no connection as out of reach", async () => {
    const home = firstMate({});
    home.screens.shown({ ...connection(), webPage: true }, undefined, {
      screen: "page-1",
      card: null,
      visible: true,
    });
    const { screens } = await home.read();
    expect(screens.find((row) => row.screen === "page-1")).toMatchObject({
      kind: "web page",
      reach: "live",
    });
    expect(screens.find((row) => row.on === "Studio Mac")).toMatchObject({
      reach: "out of reach",
      build: { said: false },
      asks: false,
    });
  });

  it("reads a phone's hello without its commit as said but not comparable", async () => {
    const home = firstMate({});
    home.screens.shown(connection(), "dev-iphone", {
      screen: "phone-1",
      card: null,
      visible: true,
    });
    const row = (await home.read()).screens.find((one) => one.screen === "phone-1");
    expect(row).toMatchObject({ kind: "phone", build: { said: true, app: "1.0.3" }, asks: false });
    expect(row?.build).not.toHaveProperty("commit");
  });

  it("asks the named head for its own state and returns it with the bare rows", async () => {
    const home = firstMate({
      "dev-macbook": {
        changes: ["window-asks", "screen-state"],
        answer: () => ({ ok: true, result: STATE("window-macbook") }),
      },
    });
    home.screens.shown(connection(), "dev-macbook", {
      screen: "window-macbook",
      card: "card-release",
      visible: true,
    });
    const read = await home.read({ screen: "window-macbook" });
    expect(read.asked?.state?.window.theme).toBe("dark");
    expect(home.asked).toHaveLength(1);
    expect(home.asked[0]?.ask.channel).toBe("inf:window:screen-state");
    expect(home.waits).toEqual([10_000]);
  });

  it("names a head by its computer's name as a window run does", async () => {
    const home = firstMate({
      "dev-macbook": {
        changes: ["window-asks", "screen-state"],
        answer: () => ({ ok: true, result: STATE("window-macbook") }),
      },
    });
    home.screens.shown(connection(), "dev-macbook", {
      screen: "window-macbook",
      card: null,
      visible: true,
    });
    expect((await home.read({ screen: "MacBook Pro" })).asked?.state?.screen).toBe(
      "window-macbook",
    );
  });

  it("never asks a head whose hello lists no screen-state, and says to update it", async () => {
    const home = firstMate({
      "dev-old": {
        changes: ["window-asks"],
        answer: () => ({ ok: true, result: STATE("window-old") }),
      },
    });
    home.screens.shown(connection(), "dev-old", {
      screen: "window-old",
      card: null,
      visible: false,
    });
    const read = await home.read({ screen: "window-old" });
    expect(home.asked).toEqual([]);
    expect(read.asked?.state).toBeUndefined();
    expect(read.screens.find((row) => row.screen === "window-old")?.note).toContain(
      "Update it there",
    );
  });

  it("gives a silent head's row with the reason after ten seconds", async () => {
    const home = firstMate({ "dev-macbook": { changes: ["window-asks", "screen-state"] } }, true);
    home.screens.shown(connection(), "dev-macbook", {
      screen: "window-macbook",
      card: null,
      visible: true,
    });
    const read = await home.read({ screen: "window-macbook" });
    expect(read.asked?.state).toBeUndefined();
    expect(read.screens.find((row) => row.screen === "window-macbook")?.note).toContain(
      "did not answer within 10 seconds",
    );
  });

  it("says when another page of the same app answered, and keeps its words out of the answer", async () => {
    const home = firstMate({
      "dev-macbook": {
        changes: ["window-asks", "screen-state"],
        answer: () => ({ ok: true, result: STATE("window-other") }),
      },
    });
    home.screens.shown(connection(), "dev-macbook", {
      screen: "window-macbook",
      card: null,
      visible: true,
    });
    const read = await home.read({ screen: "window-macbook" });
    expect(read.asked?.state).toBeUndefined();
    expect(read.screens.find((row) => row.screen === "window-macbook")?.note).toContain(
      "window-other",
    );
  });

  it("refuses a name that no head carries, and one that names several", async () => {
    const home = firstMate({});
    await expect(home.read({ screen: "nowhere" })).rejects.toThrow(/No (head|screen)|nowhere/);
    home.screens.shown(connection(), "dev-macbook", {
      screen: "window-a",
      card: null,
      visible: true,
    });
    home.screens.shown(connection(), "dev-macbook", {
      screen: "window-b",
      card: null,
      visible: false,
    });
    await expect(home.read({ screen: "MacBook Pro" })).rejects.toThrow(/More than one head/);
  });

  it("reads the build and changes the window on the first mate's own computer said, which a command-started first mate's window may differ in", async () => {
    const home = firstMate({}, false, {
      local: { version: "0.8.21", build: { source: true, commit: OLD }, changes: ["window-asks"] },
    });
    home.screens.shown(connection(), undefined, {
      screen: "window-here",
      card: null,
      visible: true,
    });
    const row = (await home.read()).screens.find((one) => one.screen === "window-here");
    expect(row).toMatchObject({
      build: { said: true, app: "0.8.21", commit: OLD, origin: "source", sameAsHome: false },
      asks: false,
    });
    const named = await home.read({ screen: "window-here" });
    expect(home.asked).toEqual([]);
    expect(named.screens.find((one) => one.screen === "window-here")?.note).toContain(
      "Update it there",
    );
  });

  it("gives the bare row and the older-app note for a computer that is connected but reported no screen", async () => {
    const home = firstMate({});
    const read = await home.read({ screen: "Old iMac" });
    expect(home.asked).toEqual([]);
    expect(read.screens.find((row) => row.on === "Old iMac")).toMatchObject({
      reach: "live",
      note: expect.stringContaining("Update it there"),
    });
    const gone = await home.read({ screen: "Studio Mac" });
    expect(gone.screens.find((row) => row.on === "Studio Mac")?.note).toContain("is not connected");
  });

  it("asks a web view page through its serving app with the browser argument, by its screen id or as browser", async () => {
    const home = firstMate({});
    const args: unknown[][] = [];
    const viewWindows = new ViewWindows({
      liveToView: (deviceId, _channel, payload) => {
        const ask = payload as WindowAsk;
        args.push([...ask.args]);
        queueMicrotask(() =>
          viewWindows.answered(ask.id, { ok: true, result: STATE("page-1") }, { kind: "captain" }),
        );
        return deviceId === "local";
      },
      wait: () => {},
    });
    const pageHome = screenStates({
      screens: home.screens,
      viewWindows,
      devices: () => [],
      ownName: () => "Office Mac mini",
      running: () => [],
      localHello: () => undefined,
      welcomedAt: () => undefined,
      supports: () => false,
      home: () => HOME,
      cardTitle: () => undefined,
    })["inf:screens:state"];
    home.screens.shown({ ...connection(), webPage: true }, undefined, {
      screen: "page-1",
      card: null,
      visible: true,
    });
    expect((await pageHome({ screen: "page-1" })).asked?.state?.screen).toBe("page-1");
    expect((await pageHome({ screen: "browser" })).asked?.state?.screen).toBe("page-1");
    expect(args).toEqual([["browser"], ["browser"]]);
  });

  it("reads a home-process window's empty hello and its web page as the home's build, and a beside page by its own hello", async () => {
    const same = firstMate({}, false, { local: { version: null, changes: [] } });
    same.screens.shown(connection(), undefined, {
      screen: "window-here",
      card: null,
      visible: true,
    });
    same.screens.shown({ ...connection(), webPage: true }, undefined, {
      screen: "page-1",
      card: null,
      visible: true,
    });
    for (const row of (await same.read()).screens.filter((one) => one.on === "Office Mac mini"))
      expect(row, row.screen).toMatchObject({
        build: { said: true, sameAsHome: true },
        asks: true,
      });
    const beside = firstMate({}, false, {
      local: { version: "0.8.21", build: { commit: OLD }, changes: ["window-asks"] },
    });
    beside.screens.shown({ ...connection(), webPage: true }, undefined, {
      screen: "page-1",
      card: null,
      visible: true,
    });
    expect((await beside.read()).screens.find((one) => one.screen === "page-1")).toMatchObject({
      kind: "web page",
      build: { said: true, app: "0.8.21", commit: OLD, sameAsHome: false },
      asks: false,
    });
  });

  it("says no window is open, not to update, for a current app that reports no screen", async () => {
    const home = firstMate({ "dev-old": { changes: ["window-asks", "screen-state"] } });
    const row = (await home.read({ screen: "Old iMac" })).screens.find(
      (one) => one.on === "Old iMac",
    );
    expect(row).toMatchObject({ asks: true, note: expect.stringContaining("no window open") });
    expect(row?.note).not.toContain("Update");
  });
});
