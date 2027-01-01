import type { AccountView } from "@shared/accounts";
import { ANTIGRAVITY_PROVIDER_ID } from "@shared/antigravity";
import { describe, expect, it } from "vitest";
import { applySetupSettings } from "./fork_accountSettings";
import type { SetupRequest } from "./fork_accountSetup";

/**
 * FORK-383's goal asks that the command's "Results must match UI for account
 * parity", and its independent review found the preference flags doing what
 * the window never offers: `--no-prefer` cleared a provider's one preference
 * whichever account was named, left a one-at-a-time provider with no active
 * account, and `--prefer` there moved running work without saying so. These
 * hold an edit's settings to what the row's menu offers.
 */

/**
 * Accounts as `inf:accounts:list` answers them: two Codex sign-ins, the first
 * preferred, and two of Antigravity, a provider that runs one account at a
 * time, the first active and the second paused.
 */
const codexPreferred: AccountView = {
  id: "acct_codex_work",
  providerId: "openai-codex",
  kind: "subscription_oauth",
  label: "work@example.com",
  enabled: true,
  connected: true,
  pinned: true,
  createdAt: 1798000000000,
};
const codexOther: AccountView = {
  ...codexPreferred,
  id: "acct_codex_home",
  label: "home@example.com",
  pinned: false,
};
const antigravityActive: AccountView = {
  ...codexPreferred,
  id: "acct_claude_work",
  providerId: ANTIGRAVITY_PROVIDER_ID,
};
const antigravityPaused: AccountView = {
  ...antigravityActive,
  id: "acct_claude_home",
  label: "home@example.com",
  enabled: false,
  pinned: false,
};

/** The app as the settings reach it: it lists these accounts and keeps every change asked of it. */
function app() {
  const changes: [string, unknown[]][] = [];
  const request = (async (channel: string, args: unknown[]) => {
    if (channel === "inf:accounts:list")
      return [codexPreferred, codexOther, antigravityActive, antigravityPaused];
    changes.push([channel, args]);
    return { ok: true };
  }) as SetupRequest;
  return { changes, request };
}

describe("an edit's settings", () => {
  it("refuse to clear the preference from an account that does not hold it, and leave the one that does", async () => {
    const { changes, request } = app();

    await expect(applySetupSettings(request, codexOther.id, { prefer: false })).rejects.toThrow(
      "home@example.com does not hold the preference, so there is none to clear; nothing changed",
    );

    expect(changes).toEqual([]);
  });

  it("clear the preference from the account that holds it", async () => {
    const { changes, request } = app();

    const changed = await applySetupSettings(request, codexPreferred.id, { prefer: false });

    expect(changes).toEqual([["inf:accounts:pin", ["openai-codex", null]]]);
    expect(changed).toEqual(["no longer preferred"]);
  });

  it("never clear the active account of a provider that runs one at a time", async () => {
    const { changes, request } = app();

    await expect(
      applySetupSettings(request, antigravityActive.id, { prefer: false }),
    ).rejects.toThrow(
      "work@example.com's provider runs one account at a time, so its active account is never cleared; make another account active with --prefer",
    );

    expect(changes).toEqual([]);
  });

  it("say that preferring such a provider's account makes it active and moves the work to it", async () => {
    const { changes, request } = app();
    // The window offers Make active on an account that is not paused.
    const resumed = { ...antigravityPaused, enabled: true };
    const listsResumed = (async (channel: string, args: unknown[]) =>
      channel === "inf:accounts:list"
        ? [antigravityActive, resumed]
        : request(channel, args)) as SetupRequest;

    const changed = await applySetupSettings(listsResumed, resumed.id, { prefer: true });

    expect(changes).toEqual([["inf:accounts:pin", [ANTIGRAVITY_PROVIDER_ID, resumed.id]]]);
    expect(changed).toEqual([
      "made active: the first mate and the running tasks on this provider's other accounts move to it",
    ]);
  });

  it("refuse to make a paused account active, unless the same edit resumes it", async () => {
    const paused = app();

    await expect(
      applySetupSettings(paused.request, antigravityPaused.id, { prefer: true }),
    ).rejects.toThrow(
      "home@example.com is paused, and its provider runs one account at a time, so making it active would leave none that can take work; resume it first, with --resume",
    );
    expect(paused.changes).toEqual([]);

    const resumed = app();
    await applySetupSettings(resumed.request, antigravityPaused.id, {
      enabled: true,
      prefer: true,
    });

    expect(resumed.changes).toEqual([
      ["inf:accounts:set-enabled", [antigravityPaused.id, true]],
      ["inf:accounts:pin", [ANTIGRAVITY_PROVIDER_ID, antigravityPaused.id]],
    ]);
  });

  it("tell a caller what was set before a later setting was refused", async () => {
    const { changes, request } = app();
    const changed: string[] = [];

    await expect(
      applySetupSettings(request, codexOther.id, { enabled: false, prefer: false }, changed),
    ).rejects.toThrow("does not hold the preference");

    expect(changes).toEqual([["inf:accounts:set-enabled", [codexOther.id, false]]]);
    expect(changed).toEqual(["paused"]);
  });
});
