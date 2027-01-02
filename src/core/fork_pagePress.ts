import { AsyncLocalStorage } from "node:async_hooks";

/** What one page's request has met so far: whether a person check it reached was left unasked. */
type PagePress = { held: boolean };

const pressing = new AsyncLocalStorage<PagePress>();

let asksDevices: () => boolean = () => true;

/**
 * Runs a web view page's request (docs/web-view.md, "Asking your approving
 * devices"): a person check it reaches is left to the approving devices, and
 * nothing it asks opens on this computer's screen, where nobody may be. The
 * mark is async-local, so it holds only where the core is called in this
 * process: `shell.dispatch` calls it directly for a page's request, and never
 * over the local door, where the mark would not travel.
 */
export function asAPagePress<T>(work: () => T): T {
  return pressing.run({ held: false }, work);
}

/**
 * Names the reader of the Settings switch "Ask your approving devices from a
 * web view page", once, as the core's settings handlers are built. Until then
 * the switch reads on, its default.
 */
export function pagePressesAskDevicesWhen(read: () => boolean): void {
  asksDevices = read;
}

/** Whether this work began with a page's request while the switch is on. */
export function pagePressAsksDevices(): boolean {
  return pressing.getStore() !== undefined && asksDevices();
}

/**
 * Leaves this computer's own person check unasked for a page's request and
 * notes it, so what the request says afterwards names where to approve.
 * False for every other request, which asks as before.
 */
export function pagePressHeld(): boolean {
  const press = pressing.getStore();
  if (!press || !asksDevices()) return false;
  press.held = true;
  return true;
}

/** Whether a person check of this page's request was left unasked (`pagePressHeld`). */
export function pagePressWasHeld(): boolean {
  return pressing.getStore()?.held === true;
}
