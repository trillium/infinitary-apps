import type { BrowserViewer } from "@core/browser/browserViews";
import { parseInvokeRequest } from "@shared/ipc";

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

  /** A window's `inf:screens:shown`, sent on and kept as that window's. */
  said(rawArgs: unknown[], viewer: BrowserViewer): Promise<unknown> {
    const [shown] = parseInvokeRequest("inf:screens:shown", rawArgs);
    const mine = this.of(viewer);
    if (shown.closed) mine.delete(shown.screen);
    else mine.add(shown.screen);
    return this.invoke("inf:screens:shown", rawArgs);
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
    for (const screen of screens)
      void this.invoke("inf:screens:shown", [
        { screen, card: null, visible: false, closed: true },
      ]).catch(() => {});
  }
}
