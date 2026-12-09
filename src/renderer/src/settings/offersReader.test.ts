import { describe, expect, it } from "vitest";
import { offersReader } from "./AllowanceReaderSheet";

/** FORK-18's approved reader-quota part: a setup-token row offers the allowance reader. */
describe("offersReader", () => {
  it("offers a reader on Claude Code access and on a setup-token file, and on no other row", () => {
    expect(offersReader({ access: "claude-settings" })).toBe(true);
    expect(offersReader({ setupToken: true })).toBe(true);
    expect(offersReader({})).toBe(false);
  });
});
