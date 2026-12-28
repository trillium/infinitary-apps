import { anonMasker } from "@shared/fork_anonMask";
import { CLAUDE_PROVIDER_ID, CODEX_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import { type AnonAccount, type AnonSources, anonRules } from "./anonNames";

/**
 * The ask: an anon mode that hides account names and email addresses in
 * the window, its cards and its panels, so a screenshot can be shared
 * (docs/fork_anon-mode.md, "What it hides"). Stand-in names only: no real
 * account's.
 */
const NONE: AnonSources = {
  signInNames: [],
  accounts: [],
  quotaRows: [],
  forgeLogins: [],
  commitIdentities: [],
  integrationAccounts: [],
  computers: [],
};

function claude(id: string, label: string): AnonAccount {
  return { id, providerId: CLAUDE_PROVIDER_ID, label };
}

const masked = (sources: Partial<AnonSources>) => anonMasker(anonRules({ ...NONE, ...sources }));

describe("anonRules", () => {
  it("names a Claude sign-in as the panels do, its address and the part before its @ alike", () => {
    const mask = masked({
      signInNames: [
        { signIn: "sharedclaude1@example.com", name: "Account 1" },
        { signIn: "sharedclaude2@example.com", name: "Account 2" },
      ],
      accounts: [
        claude("a1", "sharedclaude1@example.com"),
        claude("a2", "sharedclaude2@example.com"),
      ],
    });

    expect(mask("sharedclaude2@example.com ran low, so crew work moved to sharedclaude1.")).toBe(
      "Account 2 ran low, so crew work moved to Account 1.",
    );
  });

  it("numbers every other account after the Claude sign-ins, its label, identity and allowance row alike", () => {
    const mask = masked({
      signInNames: [{ signIn: "sharedclaude1@example.com", name: "Account 1" }],
      accounts: [
        claude("a1", "sharedclaude1@example.com"),
        {
          id: "c1",
          providerId: CODEX_PROVIDER_ID,
          label: "Work Codex",
          identity: "kfarrow@example.org",
        },
      ],
      quotaRows: [{ accountId: "c1", accountLabel: "Work Codex", account: "kfarrow-codex" }],
    });

    expect(mask("Work Codex (kfarrow@example.org, kfarrow-codex) took the task")).toBe(
      "Account 2 (Account 2, Account 2) took the task",
    );
    expect(mask("kfarrow reviewed it")).toBe("Account 2 reviewed it");
  });

  it("counts the Claude accounts this computer keeps when no sign-in is named yet", () => {
    const mask = masked({
      accounts: [
        claude("a1", "Personal"),
        claude("a2", "Account #2"),
        { id: "c1", providerId: CODEX_PROVIDER_ID, label: "kfarrow@example.org" },
      ],
    });

    expect(mask("kfarrow@example.org is signed in")).toBe("Account 3 is signed in");
    expect(mask("Personal and Account #2")).toBe("Personal and Account #2");
  });

  it("hides a project host's login, a commit's name and address, an integration's account and a computer's person", () => {
    const mask = masked({
      forgeLogins: ["kfarrow-dev"],
      commitIdentities: [{ name: "Kim Farrow", email: "kim@farrow.example.net" }],
      integrationAccounts: ["kim.f@example.net"],
      computers: [{ name: "Kim’s MacBook Pro", ownName: "studio", user: "kimf" }],
    });

    expect(mask("kfarrow-dev pushed as Kim Farrow <kim@farrow.example.net>")).toBe(
      "••• pushed as ••• <•••@•••>",
    );
    expect(mask("Kim wrote it; Farrow signed it")).toBe("••• wrote it; ••• signed it");
    expect(mask("Linked as kim.f@example.net")).toBe("Linked as •••@•••");
    expect(mask("Kim’s MacBook Pro, run by kimf")).toBe("•••’s MacBook Pro, run by •••");
  });

  it("keeps an account's own alias when a plainer source names the same word", () => {
    const mask = masked({
      signInNames: [{ signIn: "sharedclaude1@example.com", name: "Account 1" }],
      forgeLogins: ["sharedclaude1"],
    });

    expect(mask("sharedclaude1 opened the pull request")).toBe("Account 1 opened the pull request");
  });

  it("hides an organization a Claude login signs in under", () => {
    const mask = masked({
      accounts: [{ ...claude("a1", "sharedclaude1@example.com"), organization: "Farrow Labs" }],
    });

    expect(mask("Signed in under Farrow Labs")).toBe("Signed in under •••");
  });
});
