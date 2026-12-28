import { describe, expect, it } from "vitest";
import { turnReachedClaude } from "./claudeTokenLoginClient";

/**
 * The captain's choice on FORK-68: a login check counts only once Claude
 * answered. The client closes a failed turn as a success with is_error true.
 */
describe("whether a short turn reached Claude", () => {
  it("counts a success that is not an error", () => {
    expect(turnReachedClaude({ subtype: "success", is_error: false })).toBe(true);
    expect(turnReachedClaude({ subtype: "success" })).toBe(true);
  });

  it("does not count a failed turn the client closed as a success with is_error", () => {
    expect(turnReachedClaude({ subtype: "success", is_error: true })).toBe(false);
  });

  it("does not count an error result", () => {
    expect(turnReachedClaude({ subtype: "error_during_execution", is_error: true })).toBe(false);
    expect(turnReachedClaude({ subtype: "error_max_turns" })).toBe(false);
  });
});
