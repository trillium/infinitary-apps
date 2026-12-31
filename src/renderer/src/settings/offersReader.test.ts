import type { AccountView } from "@shared/accounts";
import { FACT_GAP } from "@shared/factGap";
import * as m from "@shared/i18n/messages.generated";
import type { QuotaProviderView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { offersReader } from "./AllowanceReaderSheet";
import { rowView } from "./SubscriptionsTab";

/**
 * FORK-18's approved reader-quota part: a setup-token row offers the
 * allowance reader and shows what it read. Fork-owned, so a take-upstream
 * resolution of upstream's reader files fails here (docs/claude-client.md,
 * "What guards them through a merge").
 */
describe("a setup-token row and the allowance reader", () => {
  it("offers a reader on Claude Code access and on a setup-token file, and on no other row", () => {
    expect(offersReader({ access: "claude-settings" })).toBe(true);
    expect(offersReader({ setupToken: true })).toBe(true);
    expect(offersReader({})).toBe(false);
  });

  it("shows the reader's windows with their age and a Reader tag on a token row", () => {
    const now = Date.parse("2026-12-04T09:00:00Z");
    const token: AccountView = {
      id: "acct_tok1",
      providerId: "anthropic-claude",
      kind: "subscription_oauth",
      label: "ada@example.com",
      enabled: true,
      connected: true,
      pinned: false,
      createdAt: 1,
      setupToken: true,
      allowanceReader: "quota-server --json",
    };
    const read: QuotaProviderView = {
      provider: "claude",
      label: "Claude",
      accountId: "acct_tok1",
      status: "ok",
      stale: false,
      measuredAt: now - 3 * 60_000,
      windows: [{ id: "seven_day", label: "weekly", percentRemaining: 62 }],
    };
    const view = rowView(token, read, now);
    expect(view.reader).toBe(true);
    expect(view.sub).toBe(
      [
        m.accountsSetupTokenRow(),
        m.accountsTokenLoginUnread(),
        m.settingsSubscriptionsAsOfMinutes({ minutes: "3" }).replaceAll(" ", "\u00a0"),
      ].join(FACT_GAP),
    );
    expect(view.meters.map((meter) => meter.percent)).toEqual([62]);
  });
});
