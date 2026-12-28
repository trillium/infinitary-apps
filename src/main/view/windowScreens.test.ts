import type { BrowserViewer } from "@core/browser/browserViews";
import { Screens } from "@core/devices/screens";
import { parseInvokeRequest } from "@shared/ipc";
import { describe, expect, it } from "vitest";
import { solidPng } from "../../../tests/helpers/images";
import { WindowScreens } from "./windowScreens";

// Review of FORK-403 (docs/screens.md, "Reading the screens"): every window of one app reaches a
// first mate over one shared connection, so a window closed while the app runs, or one that
// starts over on another first mate, must leave that first mate's screens instead of staying
// listed with its last card.

type Page = BrowserViewer & { go(): void };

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
    await office.app.said(shown("page-c", "card-survey"), page());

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
