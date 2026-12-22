import type { AccountView } from "@shared/accounts";
import { type QuotaSnapshotView, READING_STALE_AFTER_MS } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { AccountFacts } from "../computers/accountFacts";
import { openDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { WeeklyPaceService } from "./weeklyPaceService";

/** Monday, Jan 4 2027, after pacing may begin. */
const NOW = Date.UTC(2027, 0, 4, 20);
const DAY = 86_400_000;

function world() {
  const settings = new SettingsStore(openDatabase(scratchDir("pace-service-")));
  settings.setPaceRecord({ begins: NOW - DAY, samples: [] });
  const account = (id: string, more: Partial<AccountView> = {}) =>
    ({
      id,
      providerId: "anthropic-claude",
      label: id,
      enabled: true,
      connected: true,
      ...more,
    }) as AccountView;
  const row = (accountId: string, percentRemaining: number) => ({
    provider: "claude",
    label: "Claude",
    accountId,
    status: "ok" as const,
    stale: false,
    windows: [
      {
        id: "seven_day",
        label: "weekly",
        percentRemaining,
        // Half the week is gone.
        resetsAtMs: NOW + 3.5 * DAY,
        windowSeconds: 604_800,
      },
    ],
  });
  const state = { now: NOW, reading: null as QuotaSnapshotView | null };
  const facts = (): AccountFacts => ({
    accounts: [
      account("own"),
      account("token", { access: "setup-token" }),
      account("company", { access: "claude-settings" }),
    ],
    quota: state.reading,
    served: [],
  });
  const read = () =>
    new WeeklyPaceService({
      facts,
      computers: () => [],
      settings,
      now: () => state.now,
    }).read();
  const measure = (own: number) => {
    state.reading = {
      fetchedAt: state.now,
      providers: [row("own", own), row("token", own), row("company", 90)],
    } as QuotaSnapshotView;
  };
  return { state, read, measure };
}

describe("WeeklyPaceService", () => {
  // Intent: the approved plan, "never ... a custom API".
  it("counts the captain's own sign-in and setup token, not a token command's account", () => {
    const f = world();
    f.measure(20);
    expect(f.read()).toMatchObject({ logins: 2, pooled: { usedPercent: 80 }, holding: true });
  });

  // Intent: the approved plan card, a waiting follow-up waits until use falls
  // back; a restart of the app is not that, and an old reading holds nothing.
  it("still holds after a restart, until the last reading is as old as a stale one", () => {
    const f = world();
    f.measure(20);
    f.read();
    f.state.reading = null;
    f.state.now = NOW + 60_000;
    expect(f.read().holding).toBe(true);
    f.state.now = NOW + READING_STALE_AFTER_MS + 60_000;
    expect(f.read().holding).toBe(false);
  });
});
