import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import { TICK_PERIOD_MS, type Ticker } from "../orchestrator/ticker";
import type { CardStore } from "../storage/cardStore";
import type { Screens } from "../devices/screens";
import { CardPageServer, type CardPageServerOptions } from "./cardPageServer";
import { CardPageStore } from "./cardPageStore";
import { CardPages } from "./cardPages";

/**
 * The curated card pages (`docs/card-pages.md`): the one store of pages in the
 * data folder, the note each raises, and the sweep that ends one when its
 * cards close or its 7 days pass.
 */
export function startHomeCardPages(options: {
  dataDir: string;
  cardStore: CardStore;
  supervisor: Pick<CrewSupervisor, "cards" | "hostOps">;
  ticker: Pick<Ticker, "now" | "register">;
}): CardPages {
  const { supervisor } = options;
  const pages = new CardPages({
    store: new CardPageStore(options.dataDir),
    look: (cardId) => options.cardStore.look(cardId),
    raise: (card) => supervisor.cards.hostCards.raiseHostCard(card, { note: true }),
    // i18n-exempt: the reason is kept on the record for the crew, in English
    withdraw: (cardId, reason) =>
      supervisor.cards.hostCards.withdrawHostCard(cardId, `card page ${reason}`),
    now: options.ticker.now,
  });
  supervisor.hostOps.setCardPages({
    open: (pageId) => pages.open(pageId),
    end: (pageId) => pages.end(pageId),
    gather: (asker, input) => gatherAnswerText(pages.gather(asker, input)),
  });
  pages.sweep();
  options.ticker.register("card-pages", TICK_PERIOD_MS, () => pages.sweep());
  return pages;
}

/**
 * The listener the pages are served on. It serves nothing until the core's
 * requests are bound and `CardPages.serveWith` hears of it, which is what
 * lifts the hold on `gather_cards`.
 */
export function homeCardPageServer(options: {
  pages: CardPages;
  screens: Screens;
  approvingDevices: CardPageServerOptions["approvingDevices"];
  webViewLink: CardPageServerOptions["webViewLink"];
  style: CardPageServerOptions["style"];
}): CardPageServer {
  return new CardPageServer(options);
}

export function gatherAnswerText(answer: ReturnType<CardPages["gather"]>): string {
  if (!answer.ok) return answer.text;
  const refused = answer.refused.map((entry) => `${entry.id} (${entry.reason})`);
  // i18n-exempt: served to the model, never shown to a person
  return [
    `Page ${answer.pageId} ${answer.revised ? "revised" : "made"}: the captain has a note with Open the page and End the page.`,
    `Kept: ${answer.kept.join(", ")}.`,
    refused.length > 0 ? `Refused: ${refused.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
