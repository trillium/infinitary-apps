/**
 * The smallest the main window may be made, in its content's pixels
 * (src/main/mainWindow.ts): every screen is laid out to fit it, and the browser
 * tests draw the window at it (tests/browser/settings-width.test.tsx).
 */
export const SMALLEST_WINDOW = { width: 960, height: 640 } as const;

/**
 * Below this width the page is a phone's browser, never a Mac window (the
 * window's smallest is `SMALLEST_WINDOW.width`), so a layout kept under a
 * `(max-width: 639px)` rule, which no stylesheet can read from here, leaves
 * the window as it is (docs/web-view.md, "A phone's width").
 */
export const PHONE_LAYOUT_BELOW_PX = 640;
