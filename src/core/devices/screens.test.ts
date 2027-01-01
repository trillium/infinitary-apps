import { PAGE_REPORT_WORDS, type ScreenShow, type ScreenShown } from "@shared/screens";
import { describe, expect, it } from "vitest";
import type { BrowserViewer } from "../browser/browserViews";
import { Screens } from "./screens";

/**
 * docs/screens.md: the first mate keeps which card each window and phone
 * shows in front, named by the connection that said it, until its goodbye
 * or that connection drops (FORK-403: a program reads what card is in front
 * on any computer, the iPhone included).
 */

type Connection = BrowserViewer & { drop(): void };

function connection(): Connection {
  const listeners: (() => void)[] = [];
  return {
    show: () => {},
    onGone: (listener) => listeners.push(listener),
    drop: () => {
      for (const listener of listeners.splice(0)) listener();
    },
  };
}

function screens(now = () => 1_797_000_000_000) {
  const sent: ScreenShow[] = [];
  const kept = new Screens({
    devices: () => [
      { id: "dev-phone", name: "Field iPhone", system: "ios" },
      { id: "dev-studio", name: "Studio Mac", system: "macos" },
    ],
    homeName: () => "Office Mac mini",
    now,
    send: (show) => sent.push(show),
  });
  return { kept, sent };
}

describe("the screens a program reads", () => {
  it("names each screen's computer or phone, the card in front, and lists the screens on view first", () => {
    let at = 1_797_000_000_000;
    const { kept } = screens(() => at);
    const home = connection();
    const phone = connection();
    kept.shown(home, undefined, { screen: "window-a", card: "card-release", visible: false });
    at += 1_000;
    kept.shown(phone, "dev-phone", { screen: "phone-a", card: "card-deploy", visible: true });
    expect(kept.list()).toEqual([
      {
        screen: "phone-a",
        on: "Field iPhone",
        kind: "phone",
        card: "card-deploy",
        visible: true,
        since: 1_797_000_001_000,
      },
      {
        screen: "window-a",
        on: "Office Mac mini",
        kind: "window",
        card: "card-release",
        visible: false,
        since: 1_797_000_000_000,
      },
    ]);
  });

  it("drops a screen when its connection drops, but not one that came back on a new connection", () => {
    const { kept } = screens();
    const first = connection();
    const phone = connection();
    kept.shown(first, "dev-studio", { screen: "window-b", card: "card-release", visible: true });
    kept.shown(phone, "dev-phone", { screen: "phone-a", card: null, visible: true });
    const again = connection();
    kept.shown(again, "dev-studio", { screen: "window-b", card: "card-release", visible: true });
    first.drop();
    expect(kept.list().map((one) => one.screen)).toEqual(["phone-a", "window-b"]);
    phone.drop();
    expect(kept.list().map((one) => one.screen)).toEqual(["window-b"]);
  });

  // Review of FORK-403: every window of one app shares its connection, so a window closed while the
  // app runs leaves only through the goodbye that app says for it.
  it("drops a window's screen at its goodbye on the connection it reported on, and keeps one held by another", () => {
    const { kept } = screens();
    const studio = connection();
    kept.shown(studio, "dev-studio", { screen: "window-b", card: "card-release", visible: true });
    kept.shown(studio, "dev-studio", { screen: "window-c", card: "card-deploy", visible: false });
    const before = kept.revision();
    kept.shown(studio, "dev-studio", {
      screen: "window-b",
      card: null,
      visible: false,
      closed: true,
    });
    expect(kept.list().map((one) => one.screen)).toEqual(["window-c"]);
    expect(kept.revision()).toBe(before + 1);
    const again = connection();
    kept.shown(again, "dev-studio", { screen: "window-c", card: "card-deploy", visible: true });
    kept.shown(studio, "dev-studio", {
      screen: "window-c",
      card: null,
      visible: false,
      closed: true,
    });
    expect(kept.list().map((one) => one.screen)).toEqual(["window-c"]);
  });

  // Review of FORK-403: a window that asks its first mate directly is its own viewer, which the app
  // says is gone once per page, so each page's screen must leave when that page goes.
  it("drops the screen of a window that asks directly each time one of its pages goes", () => {
    const { kept } = screens();
    const window = connection();
    kept.shown(window, undefined, { screen: "window-a", card: "card-release", visible: true });
    window.drop();
    expect(kept.list()).toEqual([]);
    kept.shown(window, undefined, { screen: "window-d", card: "card-deploy", visible: true });
    expect(kept.list().map((one) => one.screen)).toEqual(["window-d"]);
    window.drop();
    expect(kept.list()).toEqual([]);
  });

  it("wakes a program waiting after a revision once a screen shows another card", async () => {
    const { kept } = screens();
    const window = connection();
    kept.shown(window, undefined, { screen: "window-a", card: "card-release", visible: true });
    const before = kept.revision();
    let woke = false;
    const waiting = kept.changedAfter(before, 50_000).then(() => {
      woke = true;
    });
    // The same word again is nothing new.
    kept.shown(window, undefined, { screen: "window-a", card: "card-release", visible: true });
    await Promise.resolve();
    expect(woke).toBe(false);
    kept.shown(window, undefined, { screen: "window-a", card: "card-deploy", visible: true });
    await waiting;
    expect(kept.revision()).toBe(before + 1);
  });

  it("asks the screens that show a card to draw a press, and waits only when one is on view", () => {
    const { kept, sent } = screens();
    const window = connection();
    expect(kept.press("card-release", "morning")).toBe("none");
    expect(sent).toEqual([]);
    kept.shown(window, undefined, { screen: "window-a", card: "card-release", visible: false });
    expect(kept.press("card-release", "morning")).toBe("hidden");
    kept.shown(window, undefined, { screen: "window-a", card: "card-release", visible: true });
    expect(kept.press("card-release", "morning")).toBe("seen");
    kept.release("card-release", "morning");
    kept.front("window-a", "card-deploy");
    expect(sent).toEqual([
      { card: "card-release", press: "morning" },
      { card: "card-release", press: "morning" },
      { card: "card-release", release: "morning" },
      { card: "card-deploy", screen: "window-a" },
    ]);
  });
});

// Source: FORK-1806 part page-screens: a web view page is a screen of kind browser, named by the
// computer its address belongs to, and only a page may use a page- id.
describe("a web view page as a screen", () => {
  const page = (screen: string, extra: Partial<ScreenShown> = {}): ScreenShown => ({
    screen,
    card: null,
    visible: true,
    ...extra,
  });

  it("lists a loopback page on the first mate's computer, with the reach its connection has and the task record in front", () => {
    const { kept } = screens();
    const viewer = { ...connection(), page: { reach: "watch" as const } };
    kept.said(
      viewer,
      { kind: "captain" },
      page("page-a", { kind: "browser", record: { task: "FORK-1873", tab: "timeline" } }),
    );
    expect(kept.list()).toEqual([
      {
        screen: "page-a",
        on: "Office Mac mini",
        kind: "browser",
        reach: "watch",
        record: { task: "FORK-1873", tab: "timeline" },
        card: null,
        visible: true,
        since: 1_797_000_000_000,
      },
    ]);
  });

  it("names a paired device by the machine name its address gave, else that machine name", () => {
    const { kept } = screens();
    const viewer = { ...connection(), page: { reach: "full" as const, computer: "studio mac" } };
    kept.said(viewer, { kind: "captain" }, page("page-a", { kind: "browser" }));
    const stranger = { ...connection(), page: { reach: "full" as const, computer: "kitchen-pc" } };
    kept.said(stranger, { kind: "captain" }, page("page-b", { kind: "browser" }));
    expect(kept.list().map((one) => [one.screen, one.on])).toEqual([
      ["page-a", "Studio Mac"],
      ["page-b", "kitchen-pc"],
    ]);
  });

  it("takes reach and computer from the connection, never from what the page sent", () => {
    const { kept } = screens();
    const viewer = { ...connection(), page: { reach: "watch" as const } };
    kept.said(
      viewer,
      { kind: "captain" },
      page("page-a", { kind: "browser", reach: "full", computer: "Studio Mac" }),
    );
    expect(kept.list()[0]).toMatchObject({ on: "Office Mac mini", reach: "watch" });
  });

  it("refuses a page that claims a window's id, and a window or phone that claims a page's", () => {
    const { kept } = screens();
    const asPage = { ...connection(), page: { reach: "full" as const } };
    expect(() => kept.said(asPage, { kind: "captain" }, page("window-a"))).toThrow(
      PAGE_REPORT_WORDS.notPageId,
    );
    const app = connection();
    expect(() => kept.said(app, { kind: "captain" }, page("page-a"))).toThrow(
      PAGE_REPORT_WORDS.windowClaim,
    );
    const phone = { ...connection(), phone: true };
    expect(() =>
      kept.said(phone, { kind: "captain", view: "dev-phone" }, page("page-a", { kind: "browser" })),
    ).toThrow(PAGE_REPORT_WORDS.windowClaim);
    expect(kept.list()).toEqual([]);
  });

  it("drops the page when its connection goes", () => {
    const { kept } = screens();
    const viewer = { ...connection(), page: { reach: "full" as const } };
    kept.said(viewer, { kind: "captain" }, page("page-a", { kind: "browser" }));
    viewer.drop();
    expect(kept.list()).toEqual([]);
  });
});

// Source: FORK-1806 part screen-moves: a place change reports once a scroll settles, so
// `screens` with `after` and `wait_seconds` can wait for the captain to read on.
describe("a screen's place and pin", () => {
  const read = { top: 0.2, bottom: 0.5, at_end: false, heading: "Before" };

  it("lists the place and who pinned the front", () => {
    const { kept } = screens();
    kept.shown(connection(), undefined, {
      screen: "window-a",
      card: "card-release",
      visible: true,
      place: read,
      pinned: { by: "claude" },
    });
    expect(kept.list()[0]).toMatchObject({ place: read, pinned: { by: "claude" } });
  });

  it("counts a new place as a change a waiting program wakes for, and the same place as none", () => {
    const { kept } = screens();
    const viewer = connection();
    const word = { screen: "window-a", card: "card-release", visible: true };
    kept.shown(viewer, undefined, { ...word, place: read });
    const revision = kept.revision();
    kept.shown(viewer, undefined, { ...word, place: read });
    expect(kept.revision()).toBe(revision);
    kept.shown(viewer, undefined, { ...word, place: { ...read, top: 0.4, bottom: 0.7 } });
    expect(kept.revision()).toBe(revision + 1);
    kept.shown(viewer, undefined, {
      ...word,
      place: { ...read, top: 0.4, bottom: 0.7 },
      pinned: { by: "claude" },
    });
    expect(kept.revision()).toBe(revision + 2);
  });
});

// Source: FORK-844, the captain's ask: "is it maximized? Is it not maximized? ... are you 50% down the
// card? Are you looking at the card and have a image maximized? ... For every single build", and "we can
// guide it from the MCP tools".
describe("how a screen views its card", () => {
  const word = { screen: "phone-1f0c", card: "card-chart", visible: true };
  const reading = { maximized: false, open: null };

  it("lists the view a screen says, and none for a screen built before it", () => {
    const { kept } = screens();
    kept.shown(connection(), undefined, { ...word, view: reading });
    kept.shown(connection(), undefined, {
      screen: "window-old",
      card: "card-chart",
      visible: false,
    });
    const [phone, old] = kept.list();
    expect(phone).toMatchObject({ screen: "phone-1f0c", view: reading });
    expect(old).not.toHaveProperty("view");
  });

  it("counts a new size or an opened picture as a change a waiting program wakes for, and the same view as none", () => {
    const { kept } = screens();
    const viewer = connection();
    kept.shown(viewer, undefined, { ...word, view: reading });
    const revision = kept.revision();
    kept.shown(viewer, undefined, { ...word, view: { ...reading } });
    expect(kept.revision()).toBe(revision);
    kept.shown(viewer, undefined, { ...word, view: { ...reading, maximized: true } });
    expect(kept.revision()).toBe(revision + 1);
    kept.shown(viewer, undefined, {
      ...word,
      view: { maximized: true, open: { kind: "picture", number: 2, of: 3 } },
    });
    expect(kept.revision()).toBe(revision + 2);
  });
});
