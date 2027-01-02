import { TERMINAL_RUN_WAIT_MS, TERMINAL_STEP_END_ORDER } from "@shared/terminalStep";

/**
 * The fork's own orders whose answer may take longer than the release's two
 * hours (`ORDER_ANSWER_LIMIT_MS`). The order that hears a direct run's end is
 * answered only when the command ends, and the computer waits for that up to
 * `TERMINAL_RUN_WAIT_MS`, as at a password prompt the person answers once
 * back at that computer. Ended sooner, a run still going reads as one whose
 * result did not come back: the step can be pressed again over it, and its
 * exit 0 never completes the step. Ten minutes past the computer's wait, so
 * the computer's own answer, `unknown` once that wait is over, comes first.
 */
export const FORK_ORDER_LIMITS: Readonly<Partial<Record<string, number>>> = {
  [TERMINAL_STEP_END_ORDER]: TERMINAL_RUN_WAIT_MS + 10 * 60_000,
};
