/**
 * Intent: the captain's approved share-links plan (docs/share-links.md): a
 * link is made only by the captain's own Create link click on the app's
 * share card in a window, which then opens the list of links. The same click
 * sent by the captain's infinitary-axi command, a body's script pressing it,
 * and Not now make nothing.
 */

import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { SHARE_CARD_FIELDS, SHARE_LINKS_SETTINGS_ITEM } from "@shared/shareLinks";
import { afterEach, describe, expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { asTheCommand } from "../askedFromTheCommand";
import { ShareLinks } from "../shares/shareLinks";
import { CardChoiceUnavailableError } from "./cardActions";

fakeCrewTimersEachTest();

const garden = { id: "proj-garden", key: "GAR", name: "Garden planner" };

const made: ShareLinks[] = [];
afterEach(() => {
  for (const shares of made.splice(0)) shares.close();
});

/** The share card for the garden project, put up as the app puts it up, with Create link wired. */
function proposed() {
  const h = setup(fakeCrewmate());
  const shares = new ShareLinks({
    file: join(scratchDir("share-click-"), "share-links.json"),
    port: 0,
    now: () => Date.UTC(2026, 11, 6, 17, 0),
    reads: {
      project: (id) => (id === garden.id ? garden : undefined),
      tasks: () => [],
      task: () => undefined,
      cardHeads: () => [],
      cardHead: () => undefined,
      card: () => undefined,
      thread: () => [],
      reports: () => [],
      picture: async () => undefined,
    },
    projects: {
      byKey: (key) => (key === garden.key ? garden : undefined),
      get: (id) => (id === garden.id ? garden : undefined),
    },
    raiseCard: (card) => h.supervisor.cards.hostCards.raiseHostCard(card),
  });
  made.push(shares);
  h.supervisor.hostOps.setShareLinks((arg, answers) => shares.create(arg, answers));
  const { cardId } = shares.propose({ project: "GAR", forWhom: "Robin" });
  return { h, shares, cardId };
}

const typed = (name: string) => ({
  answers: [{ name: SHARE_CARD_FIELDS.forWhom, values: [name], changed: true }],
});

describe("Create link on the share card", () => {
  it("makes the link from the captain's click in a window and opens the list of links", () => {
    const { h, shares, cardId } = proposed();
    expect(
      h.supervisor.cardActions.act(cardId, "create", "chrome", typed("Robin's sister")),
    ).toEqual({
      effect: {
        kind: "open",
        target: "settings",
        section: "general",
        item: SHARE_LINKS_SETTINGS_ITEM,
      },
    });
    expect(shares.view().links.map((link) => link.forWhom)).toEqual(["Robin's sister"]);
  });

  it("refuses the same click sent by the captain's command, and makes nothing", () => {
    const { h, shares, cardId } = proposed();
    expect(() =>
      asTheCommand(() => h.supervisor.cardActions.act(cardId, "create", "chrome", typed("Robin"))),
    ).toThrow(m.shareCreateInWindow());
    expect(shares.view().links).toEqual([]);
  });

  it("refuses a press from the card's own body, and makes nothing", () => {
    const { h, shares, cardId } = proposed();
    expect(() => h.supervisor.cardActions.act(cardId, "create", "frame")).toThrow(
      CardChoiceUnavailableError,
    );
    expect(shares.view().links).toEqual([]);
  });

  it("makes nothing on Not now", () => {
    const { h, shares, cardId } = proposed();
    h.supervisor.cardActions.act(cardId, "not-now");
    expect(shares.view().links).toEqual([]);
  });
});
