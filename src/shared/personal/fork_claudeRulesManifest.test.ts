import { personalManifestSchema } from "@shared/personal/manifest";
import { PANEL_READ_NAMES } from "@shared/personal/panelReadNames";
import { describe, expect, it } from "vitest";

/**
 * PERS-74, part read-account-rules: `claude.rules` is a name a panel's
 * manifest may declare, and a manifest naming a read that is not on the list
 * is refused. That a frame is handed only the reads it declared is
 * frameController.test.ts's and tests/card-read-grant.test.ts's.
 */
describe("a panel's declaration of claude.rules", () => {
  it("is accepted in a manifest, and a name beside it that is not a read is refused", () => {
    expect(PANEL_READ_NAMES).toContain("claude.rules");
    expect(
      personalManifestSchema.safeParse({ title: "Rules", reads: ["claude.rules"] }).success,
    ).toBe(true);
    expect(
      personalManifestSchema.safeParse({ title: "Rules", reads: ["account.rules"] }).success,
    ).toBe(false);
  });
});
