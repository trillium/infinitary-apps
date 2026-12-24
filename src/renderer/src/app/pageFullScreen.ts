/**
 * Asks a browser's page for its own full screen, or gives it back. A browser
 * refuses one unless it comes inside a press or key, so the caller's press
 * reaches this call with nothing between. A refusal leaves the Zen layout as
 * it is: words alone apply it without full screen.
 */
export function setPageFullScreen(on: boolean): void {
  if (on) {
    void document.documentElement.requestFullscreen?.().catch(() => {});
  } else if (document.fullscreenElement) {
    void document.exitFullscreen?.().catch(() => {});
  }
}
