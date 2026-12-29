import type { BrowserViewer } from "@core/browser/browserViews";
import type { ScreenPicture } from "@shared/channels/ownWindow";
import { parseInvokeRequest } from "@shared/ipc";
import { pageReport, windowReport } from "@shared/screens";
import { windowPages } from "../fork_windowPages";

// i18n-exempt: answered to a connected program, served to a model, never shown
export const WINDOW_PICTURE_WORDS = {
  closed: "The window closed before its picture was taken; screens lists the screens up now",
  blank: "The window drew nothing to take a picture of; ask again once it shows",
  slow: "The window did not draw its picture within 8 seconds; ask again once it is on screen",
  notHere: (screen: string) =>
    `No Infinitary window on this computer shows screen ${screen} now; screens lists the screens up now`,
  page: (screen: string) =>
    `Screen ${screen} is a page in a browser, which Infinitary cannot take a picture of`,
} as const;

/**
 * The screens this app's windows said they are over one connection to a
 * first mate (docs/screens.md, "Reading the screens"). The first mate sees
 * that one connection for every window and web page here, so when one goes -
 * it closes, loads another page, or starts over on another first mate - this
 * says its screen's goodbye over the connection it reported on, which a
 * switch leaves open in the background.
 */
export class WindowScreens {
  private readonly screens = new Map<BrowserViewer, Set<string>>();

  constructor(
    private readonly invoke: (channel: "inf:screens:shown", args: unknown[]) => Promise<unknown>,
  ) {}

  /**
   * A window's or web view page's `inf:screens:shown`, sent on and kept as
   * that viewer's. A page's id and fields are stamped from its connection
   * and a window may claim none of them (`pageReport`, `windowReport`).
   */
  said(rawArgs: unknown[], viewer: BrowserViewer): Promise<unknown> {
    const [reported] = parseInvokeRequest("inf:screens:shown", rawArgs);
    const shown = viewer.page ? pageReport(reported, viewer.page) : windowReport(reported);
    const mine = this.of(viewer);
    if (shown.closed) {
      mine.delete(shown.screen);
      windowPages.drop(shown.screen, viewer.runPage);
    } else {
      mine.add(shown.screen);
      if (viewer.runPage) windowPages.set(shown.screen, viewer.runPage);
    }
    return this.invoke("inf:screens:shown", [shown]);
  }

  /**
   * The first mate's `inf:window:picture`: a picture of what the window that
   * said it shows the screen draws now (docs/screens.md, "A picture of a screen").
   */
  picture(rawArgs: readonly unknown[]): Promise<ScreenPicture> {
    const [screen] = parseInvokeRequest("inf:window:picture", rawArgs);
    for (const [viewer, screens] of this.screens) {
      if (!screens.has(screen)) continue;
      if (!viewer.picture) return Promise.reject(new Error(WINDOW_PICTURE_WORDS.page(screen)));
      return viewer.picture();
    }
    return Promise.reject(new Error(WINDOW_PICTURE_WORDS.notHere(screen)));
  }

  /** Every window's screens, for the connection that carries on from this one. */
  handTo(next: WindowScreens): void {
    for (const [viewer, screens] of this.screens)
      for (const screen of screens) next.of(viewer).add(screen);
    this.screens.clear();
  }

  private of(viewer: BrowserViewer): Set<string> {
    const known = this.screens.get(viewer);
    if (known) return known;
    const made = new Set<string>();
    this.screens.set(viewer, made);
    // A viewer is heard once per page; the next page's first word listens again.
    viewer.onGone(() => this.gone(viewer, made));
    return made;
  }

  private gone(viewer: BrowserViewer, screens: Set<string>): void {
    if (this.screens.get(viewer) !== screens) return;
    this.screens.delete(viewer);
    // Out of reach, the first mate there drops the connection's screens with it.
    for (const screen of screens) windowPages.drop(screen, viewer.runPage);
    for (const screen of screens)
      void this.invoke("inf:screens:shown", [
        { screen, card: null, visible: false, closed: true },
      ]).catch(() => {});
  }
}
