import type { FirstmateApi } from "@shared/windowApi";

declare global {
  /** The commit the renderer bundle was built from, "" when its build had none (electron.vite.config.ts); undefined where nothing defined it, as in a test. */
  const __INF_RENDERER_COMMIT__: string | undefined;
  interface Window {
    infinitary: FirstmateApi;
    /** The same API under its name before the Infinitary rename. */
    firstmate: FirstmateApi;
  }
}
