import { commands } from "vitest/browser";

/**
 * What every browser test file starts from (docs/testing.md, "The browser
 * layer"): a page holding nothing an earlier file left. Each of the run's
 * browser sessions runs its files one after another in one page of one
 * origin, so the page's local and session storage, its cookies and its
 * emulated motion setting outlive the file that set them; this clears them,
 * as a launched app's fresh window profile starts empty. The mouse stays
 * where a file left it too, and a control the next file draws under it then
 * shows its label half a second later, over whatever that file reads, so
 * this moves the mouse off the page. It also collects the earlier files'
 * garbage, whose drawings otherwise hold the browser's shared memory until
 * the heap happens to need a collection. The browser project runs it before
 * each file (./freshPageSetup.ts).
 */
export async function freshPage(): Promise<void> {
  await commands.parkMouse();
  await commands.collectGarbage();
  localStorage.clear();
  sessionStorage.clear();
  await commands.clearCookies();
  // The browser context's own setting, which a fresh page opens with.
  await commands.emulateReducedMotion("no-preference");
  // The runner draws this frame inline, and the line's gap under it lets the runner's own page scroll a few
  // pixels: a file's `scrollIntoView` moves it, and every later file's pointer then lands that far off.
  // As a block the frame fills that page, which goes back to its top and has nowhere to scroll.
  (window.frameElement as HTMLElement).style.display = "block";
}
