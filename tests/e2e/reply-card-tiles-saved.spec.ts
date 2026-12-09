import { expect, test } from "@playwright/test";
import { CardService } from "../../src/core/orchestrator/cardService";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { TaskService } from "../../src/core/tasks/taskService";
import type { Card } from "../../src/shared/cards";
import { scratchDir } from "../helpers/scratchDirs";
import { conversation } from "./lastTurn";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { pressKey, runFromSearch } from "./windowKeys";

/**
 * FORK-17's first piece with the captain's two choices on the review of
 * FORK-26 (docs/composer.md, "The conversation"): the tiles show wherever a
 * message has cards, so an earlier message of a steered turn that never got
 * a reply keeps them under its bubble, and the answer to a line typed under
 * the first mate's own card keeps the other card's tile but not its own.
 * The saved rounds come from their real owners (the capture side and the
 * card service) in a hermetic home; the app only reads them.
 */
const CHART = "A monthly backlog chart";
const OWN = "Your reminders";
const OTHER = "A weekly backlog chart";

test("tiles sit under a message that got no reply and under an answer typed under the first mate's own card", async () => {
  const userDataDir = scratchDir("infinitary-reply-tiles-saved-");
  const db = openDatabase(userDataDir);
  let clock = Date.now() - 600_000;
  const tick = () => {
    clock += 1_000;
    return clock;
  };
  const tasks = new TaskService({ db, strict: true, now: () => clock });
  const cards = new CardService({
    now: () => clock,
    tasks,
    cardStore: new CardStore(db),
    syncCaptainGate: () => {},
    closeAnsweredTask: () => false,
    settleFacts: () => undefined,
    followupNotice: () => undefined,
    broadcastCrewCounts: () => {},
    broadcastEvent: () => {},
    broadcastCards: () => {},
    broadcastThread: () => {},
  });
  const note = (title: string): string => {
    tick();
    const id = cards.addFirstmateCard({ title, body: `<p>${title}.</p>`, actions: [] });
    cards.pressNote(cards.shown(id) as Card);
    return id;
  };
  const acted = (asks: string[], ref: string, kind: "card" | "reply") =>
    tasks.capture.noteDelivery(asks, {
      outcome: "action",
      kind,
      tool: "emit_card",
      ref,
      at: tick(),
    });

  // One turn read both messages: the earlier never gets a reply.
  tasks.capture.openAsk({ id: "early", text: "chart my backlog", at: tick() });
  tasks.capture.openAsk({ id: "late", text: "by month", at: tick() });
  tasks.capture.setAskReply("late", { text: "The monthly chart is on a card." });
  acted(["early", "late"], note(CHART), "card");
  for (const id of ["early", "late"]) {
    tasks.capture.setAskDelivery(id, "covered");
    tasks.capture.closeAsk(id, "closed");
    tasks.capture.markAnswered(id, null);
  }

  // A line typed under the first mate's own card; its answer shows another card.
  const own = note(OWN);
  const other = note(OTHER);
  const line = cards.addMessage(own, "captain", "chart them too");
  tasks.capture.openAsk({
    id: "under",
    text: "chart them too",
    at: line.at,
    typedUnder: { cardId: own, line: line.id },
  });
  tasks.capture.setAskReply("under", { text: "The weekly chart is on a card." });
  acted(["under"], own, "reply");
  acted(["under"], other, "card");
  tasks.capture.setAskDelivery("under", "covered");
  tasks.capture.closeAsk("under", "closed");
  tasks.capture.markAnswered("under", null);
  db.close();

  const launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { page } = launched;
    await resizeWindow(launched.app, page, { width: 1280, height: 800 });
    await runFromSearch(launched.app, page, "firstmate.reply");
    await expect(conversation(page)).toBeVisible();

    const early = conversation(page).locator('[data-conversation-round][data-kind="message"]', {
      hasText: "chart my backlog",
    });
    const tiles = (round: ReturnType<typeof early.locator>) =>
      round.locator("[data-conversation-reply-cards] [data-conversation-card]");
    // The earlier message has no reply, yet keeps its tile under its bubble.
    await expect(early.locator("[data-conversation-mate]")).toHaveCount(0);
    await expect(tiles(early)).toHaveText([new RegExp(CHART)]);

    // The answer under the first mate's own card keeps the other card's tile
    // under it, and the own card only as the round's top tile.
    const under = conversation(page).locator('[data-conversation-round][data-kind="reply"]', {
      hasText: "chart them too",
    });
    await expect(tiles(under)).toHaveText([new RegExp(OTHER)]);
    await expect(under.locator("[data-conversation-card]")).toHaveText([
      new RegExp(OWN),
      new RegExp(OTHER),
    ]);

    // A tile opens its card by key.
    await pressKey(tiles(under).first(), "Enter");
    await expect(conversation(page)).toHaveCount(0);
  } finally {
    await launched.close();
  }
});
