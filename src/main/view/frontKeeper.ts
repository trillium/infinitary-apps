import type { BrowserViewer } from "@core/browser/browserViews";

type Send = (args: unknown[]) => Promise<unknown>;

/**
 * The pages of this program reach their first mate over one connection
 * (docs/devices.md, "What is in front of the captain"), so the first mate
 * cannot tell a page that ended from the connection going. This keeps each
 * page's newest `inf:view:front` report by its source: it is told again at
 * every welcome, because a first mate that dropped forgot it, and a page
 * that goes (its window destroyed, or its document replaced) is told to the first mate as
 * gone; a page whose renderer crashed and stays is not heard to end.
 */
export class FrontKeeper {
  private readonly pages = new Map<string, unknown[]>();

  constructor(private readonly send: Send) {}

  /** Keeps a page's report, as the page asked it; a report without a source is not a page's. */
  keep(args: unknown[], viewer?: BrowserViewer): void {
    const source = (args[0] as { source?: string } | undefined)?.source;
    if (!source) return;
    if ((args[0] as { gone?: true }).gone) {
      this.pages.delete(source);
      return;
    }
    const first = !this.pages.has(source);
    // Deleted first, so the pages stay in the order they were last reported.
    this.pages.delete(source);
    this.pages.set(source, args);
    if (!first || !viewer) return;
    viewer.onGone(() => {
      const kept = this.pages.get(source);
      if (!kept) return;
      this.pages.delete(source);
      void this.send([{ ...(kept[0] as object), gone: true }]).catch(() => {});
    });
  }

  /** A new connection: the first mate holds nothing of these pages. */
  again(): void {
    for (const args of this.pages.values()) void this.send(args).catch(() => {});
  }
}
