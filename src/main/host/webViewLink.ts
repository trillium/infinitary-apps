/**
 * The web view's link for the core (docs/card-pages.md): the web view starts
 * after the core, so the app hands its reader over here once it has one.
 */
let read: (() => string | undefined) | undefined;

export function offerWebViewLink(reader: () => string | undefined): void {
  read = reader;
}

export function readWebViewLink(): string | undefined {
  return read?.();
}
