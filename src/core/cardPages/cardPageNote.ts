import { cardPageNoteId, END_CARD_PAGE_OP, OPEN_CARD_PAGE_OP } from "@shared/cardPages";
import type { Card } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import { escapeCardText } from "../orchestrator/cardText";
import type { CardPage } from "./cardPageStore";

/**
 * A page's one host note (`docs/card-pages.md`): the card titles, and Open the
 * page and End the page. It holds no key and no address; the press asks the
 * home for the address.
 */
export function cardPageNote(
  page: CardPage,
  cards: readonly { id: string; title?: string; closed?: boolean }[],
  options: { canOpen: boolean },
): Omit<Card, "author" | "priority" | "status" | "createdAt" | "replies"> {
  const rows = cards
    .map((card) => {
      const title = escapeCardText(card.title ?? card.id);
      return `<li>${title}${card.closed === false ? "" : ` <span class="inf-muted">(${escapeCardText(m.cardPageNoteClosedMark())})</span>`}</li>`;
    })
    .join("");
  const why = page.why ? `<p>${escapeCardText(page.why)}</p>` : "";
  return {
    id: cardPageNoteId(page.id),
    title: m.cardPageNoteTitle({ title: page.title }),
    meta: m.cardPageNoteMeta(),
    body: `<p>${escapeCardText(m.cardPageNoteLead())}</p>${why}<ul>${rows}</ul>`,
    actions: [
      ...(options.canOpen
        ? [
            {
              id: "open-card-page",
              label: m.cardPageOpen(),
              variant: "primary" as const,
              default: true,
              effect: { kind: "host" as const, op: OPEN_CARD_PAGE_OP, arg: page.id },
            },
          ]
        : []),
      {
        id: "end-card-page",
        label: m.cardPageEnd(),
        variant: options.canOpen ? ("secondary" as const) : ("primary" as const),
        ...(options.canOpen ? {} : { default: true }),
        effect: { kind: "host" as const, op: END_CARD_PAGE_OP, arg: page.id },
      },
    ],
  };
}
