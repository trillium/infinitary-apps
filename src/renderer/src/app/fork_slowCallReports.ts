import type { SlowCallReport } from "@shared/fork_slowCallReports";
import {
  SLOW_CALL_DEFAULT_MS,
  SLOW_CALLS_PER_REPORT,
  type SlowCallLimit,
  setSlowCallLimit,
  takeSlowCalls,
} from "@shared/fork_slowCalls";
import { thisDesktop } from "../design/core/desktop";

const REPORT_EVERY_MS = 1000;

let limitMs: SlowCallLimit = SLOW_CALL_DEFAULT_MS;
let calls: SlowCallReport["calls"] = [];

function report(): void {
  const timed = calls;
  calls = [];
  window.infinitary.settings.reportSlowCalls({ limitMs, calls: timed }).catch(() => {});
}

/** Goes by a limit the first mate holds, and tells this window's app, which may have no first mate of its own. */
export function applySlowCallLimit(limit: SlowCallLimit): void {
  limitMs = limit;
  setSlowCallLimit(limit);
  report();
}

/**
 * Sends this window's slow calls to its app's log (docs/fork_slow-calls.md,
 * "The window"), at the limit the first mate's setting gives, read again each
 * time the window takes focus. A browser's page has no log to send them to.
 */
export function followSlowCalls(): void {
  if (thisDesktop().inBrowser) {
    setSlowCallLimit(0);
    return;
  }
  takeSlowCalls((call) => {
    if (calls.length === 0) setTimeout(report, REPORT_EVERY_MS);
    if (calls.length < SLOW_CALLS_PER_REPORT) calls.push(call);
  });
  const read = () =>
    window.infinitary.settings
      .getSlowCallLimit()
      .then(applySlowCallLimit)
      // A first mate older than the setting has none: this window keeps the default.
      .catch(() => {});
  void read();
  window.addEventListener("focus", () => void read());
}
