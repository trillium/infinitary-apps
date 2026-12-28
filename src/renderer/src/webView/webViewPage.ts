/**
 * The page's own mark that it runs in a browser through the web view
 * (docs/web-view.md), put on its root by the bridge once it gave the page its
 * API. The window's own channels, such as the folder and file pickers, are
 * this computer's: the page reads the mark to say so before asking, since
 * the host's refusal comes back as wire text in English only.
 */
export const WEB_VIEW_PAGE_ATTRIBUTE = "data-web-view-page";

export function markWebViewPage(): void {
  document.documentElement.setAttribute(WEB_VIEW_PAGE_ATTRIBUTE, "");
}

export function isWebViewPage(): boolean {
  // Read where no page draws too, such as a unit test of a folder pick.
  return (
    typeof document !== "undefined" &&
    document.documentElement.hasAttribute(WEB_VIEW_PAGE_ATTRIBUTE)
  );
}
