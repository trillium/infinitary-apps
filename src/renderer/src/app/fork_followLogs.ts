import { followSlowCalls } from "./fork_slowCallReports";
import { followInteractions } from "./interactionTrail";

/**
 * What this window tells its app's logs: each press, what it led to and how it
 * ended (docs/interaction-trail.md), and each of its functions that took long
 * to return (docs/fork_slow-calls.md).
 */
export function followLogs(): void {
  followInteractions();
  followSlowCalls();
}
