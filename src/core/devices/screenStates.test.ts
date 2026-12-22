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

function firstMate(windows: Record<string, Window>, expire = false) {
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
});
