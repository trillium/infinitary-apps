/**
 * The captain's choice on INA-437's review card (card-dd91eb5e): the Use a
 * setup token button wakes the first mate with the account and the computer,
 * through the real `CardActions`, where a host card's plain choice only closes.
 */

import { withAnythingElse } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import { describe, expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import { claudeOwnFolderCard } from "./hostCards";

fakeCrewTimersEachTest();

function press(actionId: string, value?: unknown, chosen: (key: string) => void = () => {}) {
  const h = setup(fakeCrewmate());
  h.supervisor.hostOps.setSetupTokenChosen(chosen);
  h.supervisor.cards.hostCards.raiseHostCard(
    claudeOwnFolderCard({
      accountId: "dev1:acct_max",
      label: "alex@example.com",
      where: "on Mac mini",
      setupToken: true,
    }),
  );
  const before = h.ops.length;
  h.supervisor.cardActions.act("card-claude-own-folder-dev1:acct_max", actionId, "chrome", value);
  return { h, told: h.ops.slice(before) };
}

describe("Use a setup token on a Claude once-more sign-in card", () => {
  it("tells the first mate the card, the account, the computer and what to do, and closes the card", () => {
    const { h, told } = press("use-setup-token");
    expect(told).toHaveLength(1);
    expect(told[0]).toContain(m.cardClaudeOwnFolderUseToken());
    expect(told[0]).toContain("Sign in to alex@example.com on Mac mini once more");
    expect(told[0]).toContain("setup-token file");
    expect(told[0]).toContain("Never print or paste a token");
    expect(h.supervisor.cards.get("card-claude-own-folder-dev1:acct_max")?.status).not.toBe(
      "ready",
    );
  });

  // Review of INA-437: words typed beside the button must not start a second wake.
  it("wakes the first mate once, with the words, when words ride the press", () => {
    const { told } = press("use-setup-token", {
      answers: withAnythingElse([], "Use the token from the MacBook"),
    });
    expect(told).toHaveLength(1);
    expect(told[0]).toContain("Use the token from the MacBook");
    expect(told[0]).toContain("setup-token file");
    expect(told[0]).not.toContain("already carried out");
  });

  // The captain's pick: the host brings the card back after a wait, which starts at this press.
  it("opens the account's token path, naming the account, only for this button", () => {
    const opened: string[] = [];
    press("use-setup-token", undefined, (key) => opened.push(key));
    press("sign-in", undefined, (key) => opened.push(key));
    expect(opened).toEqual(["dev1:acct_max"]);
  });

  it("does not wake the first mate for the other button", () => {
    const { told } = press("sign-in");
    expect(told).toEqual([]);
  });
});
