import type { AccountView } from "@shared/accounts";
import type { ComputerSignIns } from "@shared/signIns";
import { describe, expect, it } from "vitest";
import { computerSelectors, computersSaying } from "../../../tests/helpers/accountSelectors";
import { startClaudeAccountCards } from "./claudeAccountCardsHost";

/**
 * INA-445, the card's Use a setup token: another computer's token row serves
 * the card's login by the login's email, whatever name the row was kept
 * under, and by organization only when both rows name one.
 */

const NOW = Date.parse("2026-12-03T12:00:00Z");
const MINI = "6f1c2a1e-5b7d-4c55-9a43-1f0e2d3c4b5a";
const STUDIO = "9a2b7c40-1d6e-4f3a-8b52-0c7e4d1a9f68";

type Card = { actions?: { label?: string; effect?: { op?: string; arg?: string } }[] };

function claude(id: string, extra: Partial<AccountView> = {}): AccountView {
  return {
    id,
    providerId: "anthropic-claude",
    kind: "subscription_oauth",
    label: `${id}@example.com`,
    enabled: true,
    connected: true,
    pinned: false,
    createdAt: 1,
    claudeLogin: "own-folder",
    ...extra,
  };
}

/** The Mac mini's card account on the Terminal login, and a row on the Mac studio. */
function cardFor(mini: AccountView, studioRow: AccountView) {
  const said: Record<string, ComputerSignIns> = {
    [MINI]: { providers: [], accounts: [mini], quota: null },
    [STUDIO]: { providers: [], accounts: [studioRow], quota: null },
  };
  const up = new Map<string, Card>();
  let tick = () => {};
  startClaudeAccountCards({
    computerIds: () => [MINI, STUDIO],
    computers: () =>
      computersSaying((id) => said[id], {
        now: () => NOW,
        names: { [MINI]: "Mac mini", [STUDIO]: "Mac studio" },
      }),
    selectors: () => computerSelectors((id) => said[id], { now: () => NOW }),
    tasks: { listActive: () => [] },
    boundAccount: () => undefined,
    waitsToRun: () => false,
    servedModel: () => undefined,
    switchAccount: async () => {
      throw new Error("nothing moves by itself here");
    },
    couldNotMove: (_task, _from, error) => {
      throw error;
    },
    cards: {
      raiseHostCard: (card) => {
        up.set(card.id, card as Card);
      },
      withdrawHostCard: (id) => {
        up.delete(id);
      },
    },
    adoptsSetupTokens: () => true,
    mintsSetupTokens: () => true,
    ticker: {
      now: () => NOW,
      register: (_name, _cadence, run) => {
        tick = () => run(NOW);
        return () => {};
      },
    },
  });
  tick();
  return [...up.values()].flatMap((card) => card.actions ?? []).map((a) => a.effect?.op);
}

// The label is a name the person chose, unlike the login: matching on it was the first-round defect.
const mini = claude("alex", {
  claudeLogin: "terminal",
  label: "Alex at work",
  identity: "alex@example.com",
});
const studio = (extra: Partial<AccountView>) =>
  claude("studio-token", {
    label: "my work token",
    setupToken: true,
    tokenLogin: { login: "Alex@Example.com" },
    ...extra,
  } as Partial<AccountView>);

describe("which token row serves a card's login", () => {
  it("copies from another computer whose row signs in as the same email, however it is named", () => {
    expect(cardFor(mini, studio({}))).toContain("use-setup-token");
  });

  it("makes a new token when the other row's login is another email", () => {
    const ops = cardFor(mini, studio({ tokenLogin: { login: "sam@example.com" } } as never));
    expect(ops).toContain("mint-setup-token");
    expect(ops).not.toContain("use-setup-token");
  });

  it("makes a new token when both rows name an organization and they differ", () => {
    const ops = cardFor(
      { ...mini, organization: "Alex's Org" },
      studio({ organization: "Other Org" }),
    );
    expect(ops).toContain("mint-setup-token");
  });
});
