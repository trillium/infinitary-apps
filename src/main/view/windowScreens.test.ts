import type { BrowserViewer } from "@core/browser/browserViews";
import { Screens } from "@core/devices/screens";
import { parseInvokeRequest } from "@shared/ipc";
import { describe, expect, it } from "vitest";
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
