import type { Screens } from "../devices/screens";
import type { HostCapabilities } from "../host";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import { TICK_PERIOD_MS, type Ticker } from "../orchestrator/ticker";
import type { ApprovingDevice } from "../secrets/approvalCard";
import type { CardStore } from "../storage/cardStore";
import { CardPageServer } from "./cardPageServer";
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
  screens: Screens;
  secrets: () => { approvingDevices(): ApprovingDevice[] };
  host: Pick<HostCapabilities, "webViewLink" | "clientCopyStyle">;
}): { cardPages: CardPages; cardPageServer: CardPageServer } {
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
    unreachable: () => pages.unreachable(),
    gather: (asker, input) => gatherAnswerText(pages.gather(asker, input)),
  });
  pages.sweep();
  options.ticker.register("card-pages", TICK_PERIOD_MS, () => pages.sweep());
  // It serves nothing until the core binds its requests and hands it to
  // `serveWith`, which is what lifts the hold on `gather_cards`.
  const cardPageServer = new CardPageServer({
    pages,
    screens: options.screens,
    approvingDevices: () => options.secrets().approvingDevices(),
    webViewLink: () => options.host.webViewLink?.(),
    style: () => options.host.clientCopyStyle?.() ?? "",
  });
  return { cardPages: pages, cardPageServer };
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
