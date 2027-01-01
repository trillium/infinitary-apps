import type { AccountView } from "@shared/accounts";
import {
  type AccountModelRules,
  accountMayRun,
  NO_ACCOUNT_MODEL_RULES,
} from "@shared/fork_accountModels";
import { type QuotaSnapshotView, READING_STALE_AFTER_MS } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { AccountFacts } from "../computers/accountFacts";
import { openDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import { WeeklyPaceService } from "./fork_weeklyPaceService";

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
  // Half the week is gone.
  let resetsIn = 3.5 * DAY;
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
        resetsAtMs: NOW + resetsIn,
        windowSeconds: 604_800,
      },
    ],
  });
  const state = {
    now: NOW,
    reading: null as QuotaSnapshotView | null,
    rules: NO_ACCOUNT_MODEL_RULES as AccountModelRules,
  };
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
      mayRun: (key, model) => accountMayRun(state.rules, key, model).ok,
      settings,
      now: () => state.now,
    }).read();
  const measure = (own: number, token = own) => {
    state.reading = {
      fetchedAt: state.now,
      providers: [row("own", own), row("token", token), row("company", 90)],
    } as QuotaSnapshotView;
  };
  const resetIn = (ms: number) => {
    resetsIn = ms;
  };
  return { settings, state, read, measure, resetIn };
}

describe("WeeklyPaceService", () => {
  // Intent: the approved plan, "never ... a custom API".
  it("counts the captain's own sign-in and setup token, not a token command's account", () => {
    const f = world();
    f.measure(20);
    expect(f.read()).toMatchObject({ logins: 2, pooled: { usedPercent: 80 }, holding: true });
  });

  // Intent: the approved plan, "one rule adds up the weekly use of your own Claude
  // accounts that may run builds"; finding pace-counts-model-limited-accounts.
  it("leaves out a login the account model rules keep to Fable", () => {
    const f = world();
    // The build account is 80% used at half the week; the Fable-only one is 5% used.
    f.measure(20, 95);
    f.state.rules = { accounts: { token: ["anthropic-claude/claude-fable-*"] }, only: {} };
    expect(f.read()).toMatchObject({ logins: 1, pooled: { usedPercent: 80 }, holding: true });
  });

  // Intent: the same rule; builds start on Sonnet 5.5, so a login kept to it still counts.
  it("counts a login the rules keep to one build model", () => {
    const f = world();
    f.measure(20, 95);
    f.state.rules = { accounts: { token: ["anthropic-claude/claude-sonnet-5-5"] }, only: {} };
    expect(f.read()).toMatchObject({ logins: 2, pooled: { usedPercent: 42.5 }, holding: false });
  });


  // Intent: the approved plan card, use falls back to the even line and the
  // waiting follow-ups start by themselves.
  it("stops holding once use is back under the line", () => {
    const f = world();
    f.measure(20);
    expect(f.read().holding).toBe(true);
    f.state.now = NOW + 60_000;
    f.measure(60);
    expect(f.read().holding).toBe(false);
  });

  // Intent: the approved plan, it begins at the first weekly reset after
  // install.
  it("holds nothing before pacing begins", () => {
    const f = world();
    f.settings.setPaceRecord({ begins: NOW + DAY, samples: [] });
    f.measure(20);
    expect(f.read()).toMatchObject({ pooled: { ahead: true }, holding: false });
    f.state.now = NOW + DAY;
    f.measure(20);
    expect(f.read().holding).toBe(true);
  });

  // Intent: the approved plan, in the last 48 hours before the reset held work
  // starts when the other work's rate would leave allowance unused.
  it("lets held work go near a reset when what is left would go unused", () => {
    const f = world();
    f.resetIn(DAY);
    f.measure(10);
    expect(f.read()).toMatchObject({ expiring: false, holding: true });
    // Nothing else used any of it for two days.
    f.settings.setPaceRecord({
      begins: NOW - DAY,
      samples: [
        { at: NOW - 47 * 3_600_000, used: { own: 90, token: 90 } },
        { at: NOW - 60_000, used: { own: 90, token: 90 } },
      ],
    });
    expect(f.read()).toMatchObject({ pooled: { ahead: true }, expiring: true, holding: false });
  });

  // Intent: the approved plan card, "If a reading is missing or old, nothing is
  // held": old counts from when the allowance was measured.
  it("lets go once the measurement itself is old, however recently it was read", () => {
    const f = world();
    f.measure(20);
    f.state.now = NOW + 20 * 60_000;
    expect(f.read().holding).toBe(true);
    f.state.reading = null;
    f.state.now = NOW + READING_STALE_AFTER_MS + 60_000;
    expect(f.read().holding).toBe(false);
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
