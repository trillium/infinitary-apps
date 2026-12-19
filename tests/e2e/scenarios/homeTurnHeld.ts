import type { Scenario } from "../mockProvider";

export const HOME_TURN_HELD_ASK = "look over the crew while I walk to the MacBook";

/**
 * A first mate turn started by words typed at home, held until the journey
 * lets it go (`releaseThreadAnswer`), so words typed on another computer join
 * that turn. What they ask for then runs inside a turn the home's window
 * began, where the window that asked is no sign of the computer they came from.
 */
export const homeTurnHeld: Scenario =
  () =>
  ({ isFirstmate, wantsStream, latestUserTail, hasToolResults }) => {
    if (!isFirstmate || !wantsStream || hasToolResults) return undefined;
    if (!latestUserTail.includes(HOME_TURN_HELD_ASK)) return undefined;
    return { threadHeld: [{ name: "crew_status", args: {} }] };
  };
