import type { ScreenShow } from "@shared/screens";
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

  // FORK-844, the captain: "is it maximized? ... are you 50% down the card? Are you looking at the card and have a
  // image maximized? All that information should be in there."
  it("lists how a screen views its card, and wakes a waiting program when only that changed", async () => {
    const { kept } = screens();
    const window = connection();
    const phone = connection();
    const at = { screen: "window-a", card: "card-release", visible: true };
    const half = { maximized: true, scroll: 0.5, open: null };
    kept.shown(window, undefined, { ...at, view: half });
    // A phone built before views says none, which is not the same word as a card not drawn yet.
    kept.shown(phone, "dev-phone", { screen: "phone-a", card: "card-deploy", visible: true });
    expect(kept.list().map((one) => [one.screen, "view" in one ? one.view : "no word"])).toEqual([
      ["window-a", half],
      ["phone-a", "no word"],
    ]);

    const before = kept.revision();
    kept.shown(window, undefined, { ...at, view: { ...half } });
    expect(kept.revision()).toBe(before);
    const waiting = kept.changedAfter(before, 50_000);
    const picture = { ...half, open: { kind: "picture" as const, number: 2, of: 3 } };
    kept.shown(window, undefined, { ...at, view: picture });
    await waiting;
    expect(kept.list().find((one) => one.screen === "window-a")?.view).toEqual(picture);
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
