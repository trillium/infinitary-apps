import type { BrowserViewer } from "@core/browser/browserViews";
import { Screens } from "@core/devices/screens";
import { parseInvokeRequest } from "@shared/ipc";
import { describe, expect, it } from "vitest";
import { solidPng } from "../../../tests/helpers/images";
import { windowPages } from "../fork_windowPages";
import type { RunPage } from "../windowRuns";
import { WindowScreens } from "./windowScreens";

// Review of FORK-403 (docs/screens.md, "Reading the screens"): every window of one app reaches a
// first mate over one shared connection, so a window closed while the app runs, or one that
// starts over on another first mate, must leave that first mate's screens instead of staying
// listed with its last card.

type Page = BrowserViewer & { go(): void };

/** The page a run's ask is sent to. */
const runPage = (): RunPage => ({ isDestroyed: () => false, send: () => {} });

/** A window's page as the app's main process sees it: gone when the window closes or loads another page. */
function page(): Page {
  let listeners: (() => void)[] = [];
  return {
    show: () => {},
    onGone: (listener) => listeners.push(listener),
    go: () => {
      const heard = listeners;
      listeners = [];
      for (const listener of heard) listener();
    },
  };
}

/** A first mate's screen record and this app's one connection to it. */
function firstMate() {
  const kept = new Screens({ devices: () => [], now: () => 1_797_000_000_000, send: () => {} });
  const connection: BrowserViewer = { show: () => {}, onGone: () => {} };
  // The first mate reads each word against the contract, as its dispatcher does.
  const app = new WindowScreens(async (channel, args) =>
    kept.said(connection, { kind: "captain" }, ...parseInvokeRequest(channel, args)),
  );
  return { kept, app, screens: () => kept.list().map((one) => one.screen) };
}

const shown = (screen: string, card: string | null) => [{ screen, card, visible: true }];

describe("the screens this app's windows show over one connection", () => {
  it("drops a window's screen when it closes or starts over on another first mate, and keeps the window beside it", async () => {
    const office = firstMate();
    const releasePage = page();
    const deployPage = page();
    await office.app.said(shown("window-a", "card-release"), releasePage);
    await office.app.said(shown("window-b", "card-deploy"), deployPage);
    expect(office.screens()).toEqual(["window-a", "window-b"]);

    releasePage.go();
    await Promise.resolve();
    expect(office.screens()).toEqual(["window-b"]);

    // A switch starts the window over on the other first mate; the connection here stays open.
    const studio = firstMate();
    deployPage.go();
    await studio.app.said(shown("window-b", "card-survey"), deployPage);
    expect(office.screens()).toEqual([]);
    expect(studio.screens()).toEqual(["window-b"]);
  });
});

describe("a picture of one of this app's screens", () => {
  // FORK-861: the first mate asks this app for a picture of the screen a program named, and the
  // window that said it shows that screen takes it; the window beside it, or a page in a browser
  // the app serves, takes none in its place.
  it("asks the window that shows the screen, and refuses a browser page and a screen it does not show", async () => {
    const office = firstMate();
    const taken: string[] = [];
    const windowOf = (name: string, red: number): Page => ({
      ...page(),
      picture: async () => {
        taken.push(name);
        return { ...solidPng(red, 0, 0), width: 1600, height: 1000 };
      },
    });
    await office.app.said(shown("window-a", "card-release"), windowOf("release window", 200));
    await office.app.said(shown("window-b", "card-deploy"), windowOf("deploy window", 90));
    await office.app.said(
      [{ screen: "page-c", card: "card-survey", visible: true, kind: "browser" }],
      { ...page(), page: { reach: "full" } },
    );

    await expect(office.app.picture(["window-b"])).resolves.toEqual({
      ...solidPng(90, 0, 0),
      width: 1600,
      height: 1000,
    });
    expect(taken).toEqual(["deploy window"]);
    await expect(office.app.picture(["page-c"])).rejects.toThrow(
      "Screen page-c is a page in a browser, which Infinitary cannot take a picture of",
    );
    await expect(office.app.picture(["window-z"])).rejects.toThrow(
      "No Infinitary window on this computer shows screen window-z now",
    );
    expect(taken).toEqual(["deploy window"]);
  });
});

// Source: FORK-1806 part page-screens: a page may claim only a page- id, never a window's.
describe("a page's report over the app's one connection", () => {
  it("is kept as a browser screen with the reach the host serves, and a window may not claim a page's id", async () => {
    const office = firstMate();
    const viewer = { ...page(), page: { reach: "watch" as const } };
    await office.app.said(
      [{ screen: "page-a", card: null, visible: true, kind: "browser" }],
      viewer,
    );
    expect(office.kept.list()[0]).toMatchObject({
      screen: "page-a",
      kind: "browser",
      reach: "watch",
    });
    expect(() =>
      office.app.said([{ screen: "window-x", card: null, visible: true }], viewer),
    ).toThrow();
    expect(() =>
      office.app.said([{ screen: "page-z", card: null, visible: true, kind: "browser" }], page()),
    ).toThrow();
    viewer.go();
    await Promise.resolve();
    expect(office.screens()).toEqual([]);
  });
});

// Source: review of FORK-1873: a window's id reaches that window alone (`windowPages`), so what
// WindowScreens keeps of each report decides which window a run by id goes to.
describe("the window a screen id reaches", () => {
  it("is the page that reported it, until its goodbye or its going, and never an older page's goodbye over a newer page", async () => {
    const office = firstMate();
    const first = { ...page(), runPage: runPage() };
    const second = { ...page(), runPage: runPage() };
    await office.app.said(shown("window-a", null), first);
    await office.app.said(shown("window-b", null), second);
    expect(windowPages.get("window-a")).toBe(first.runPage);
    expect(windowPages.get("window-b")).toBe(second.runPage);

    await office.app.said(
      [{ screen: "window-a", card: null, visible: false, closed: true }],
      first,
    );
    expect(windowPages.get("window-a")).toBeUndefined();

    // The window starts over on a new page that reports the same id before the old page's goodbye.
    const later = { ...page(), runPage: runPage() };
    await office.app.said(shown("window-b", null), later);
    expect(windowPages.get("window-b")).toBe(later.runPage);
    second.go();
    expect(windowPages.get("window-b")).toBe(later.runPage);

    later.go();
    expect(windowPages.get("window-b")).toBeUndefined();
  });
});
