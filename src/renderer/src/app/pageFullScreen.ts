/**
 * Asks a browser's page for its own full screen, or gives it back. A browser
 * refuses one unless it comes inside a press or key, so the caller's press
 * reaches this call with nothing between; a refusal is told to `refused`.
 */
export function setPageFullScreen(on: boolean, refused: () => void): void {
  if (on) {
    void document.documentElement.requestFullscreen?.().catch(refused);
  } else if (document.fullscreenElement) {
    void document.exitFullscreen?.().catch(() => {});
  }
}
