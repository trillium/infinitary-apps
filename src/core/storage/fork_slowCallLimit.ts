import { SLOW_CALL_DEFAULT_MS, SLOW_CALL_LIMITS, type SlowCallLimit } from "@shared/fork_slowCalls";
import type { SettingsStore } from "./settingsStore";

/** The settings table's row for "Log slow calls" (Settings, General). */
export const SLOW_CALLS = "slow-calls";

type Rows = Pick<SettingsStore, "prefixed">;

/**
 * From how many milliseconds a call is logged (docs/fork_slow-calls.md), 0 for
 * none: `SLOW_CALL_DEFAULT_MS` in a home that never saved one.
 */
export function slowCallLimit(settings: Rows): SlowCallLimit {
  const saved = settings.prefixed(SLOW_CALLS).get("");
  return SLOW_CALL_LIMITS.find((limit) => limit === saved) ?? SLOW_CALL_DEFAULT_MS;
}

export function saveSlowCallLimit(settings: Rows, limit: SlowCallLimit): void {
  settings.prefixed(SLOW_CALLS).set("", limit);
}
