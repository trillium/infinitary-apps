import { createHash } from "node:crypto";
import type { Card, CardAnswer } from "@shared/cards";
import { FIRSTMATE_CARD_META } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import { cardWordsMark, englishOf, type Said, said, saidMark } from "@shared/i18n/said";
import {
  SHARE_CARD_FIELDS as FIELDS,
  SHARE_LINKS_PORT,
  type ShareDepth,
  type ShareLasts,
  type ShareLinksView,
  type ShareLinkView,
  type ShareOffer,
  type ShareScope,
  shareDepthSchema,
  shareEndsAt,
  shareLastsSchema,
  shareLinkPath,
  shareOfferSchema,
  shareProposalSchema,
} from "@shared/shareLinks";
import { escapeCardText } from "../orchestrator/cardText";
import { type ShareReads, ShareServer } from "./shareServer";
import { type ShareLinkRecord, ShareStore } from "./shareStore";

/**
 * Share links (docs/share-links.md): the share card, the links it makes, and
 * the listener that serves them. A proposal - a window's Share this project
 * or Share this card, or the first mate's `share-link` line - only puts up
 * the share card, which lists exactly what the link would show. Only the
 * captain's Create link click on it makes a link (`create`); the card
 * action refuses that click from the captain's command, a body's frame or
 * any agent's card (`cardActions.ts`). Remove ends a link at once. The
 * listener starts when a link that can still open is kept, and stops when
 * Remove leaves none.
 */

export type ShareLinksOptions = {
  file: string;
  /** The port the listener asks for first (`SHARE_LINKS_PORT`; a test names its own). */
  port?: number;
  now: () => number;
  reads: ShareReads;
  projects: {
    byKey: (key: string) => { id: string; key: string; name: string } | undefined;
    get: (id: string) => { id: string; key: string; name: string } | undefined;
  };
  raiseCard: (card: Omit<Card, "author" | "priority" | "status" | "createdAt" | "replies">) => void;
};

const ALL_CARDS_SHOWN = 12;

export class ShareLinks {
  private readonly store: ShareStore;
  private readonly server: ShareServer;

  constructor(private readonly options: ShareLinksOptions) {
    this.store = new ShareStore(options.file);
    this.server = new ShareServer({ store: this.store, reads: options.reads, now: options.now });
  }

  /** Listens when a kept link can still open; stops when none can. */
  async sync(): Promise<void> {
    if (this.store.list().some((link) => this.live(link))) {
      await this.server.listen(this.options.port ?? SHARE_LINKS_PORT);
    } else this.server.close();
  }

  close(): void {
    this.server.close();
  }

  view(): ShareLinksView {
    return { links: this.store.list().map((link) => this.linkView(link)) };
  }

  /**
   * Puts up the share card for a proposal, after checking it names a project
   * or cards that exist. Answers the card's id and what the first mate is
   * told; throws why nothing went up.
   */
  propose(raw: unknown): { cardId: string; text: string } {
    const proposal = shareProposalSchema.parse(raw);
    let scope: ShareScope;
    if (proposal.project !== undefined) {
      const project =
        this.options.projects.byKey(proposal.project) ??
        this.options.projects.get(proposal.project);
      if (!project) throw new Error(`No project has the key ${proposal.project}.`);
      scope = { kind: "project", projectId: project.id };
    } else {
      const cards = [...new Set(proposal.cards ?? [])];
      const missing = cards.filter((id) => !this.options.reads.cardHead(id));
      if (missing.length > 0) throw new Error(`No card has the id ${missing.join(", ")}.`);
      // The app's own notices speak to the captain about this computer, so no link shows one.
      const notices = cards.filter((id) => this.options.reads.cardHead(id)?.author === "host");
      if (notices.length > 0)
        throw new Error(
          `${notices.join(", ")} is one of the app's own notices, which no link shows.`,
        );
      scope = { kind: "cards", cards };
    }
    const offer: ShareOffer = {
      scope,
      ...(proposal.forWhom ? { forWhom: proposal.forWhom } : {}),
    };
    const card = this.shareCard(offer);
    this.options.raiseCard(card);
    return {
      cardId: card.id,
      // i18n-exempt: tool answer served to the first mate, never shown to a person
      text: `The captain's share card is up (${card.id}). It lists what the link would show; nothing is shared until they press Create link, and the link itself never reaches you. Say nothing more about it now.`,
    };
  }

  /** The captain's Create link click: the card's offer, with its name, depth and length. */
  create(arg: string | undefined, answers?: readonly CardAnswer[]): void {
    const offer = offerOf(arg);
    if (!offer) return;
    const pick = (name: string) => answers?.find((answer) => answer.name === name)?.values[0];
    const typed = pick(FIELDS.forWhom)?.trim();
    const depth = shareDepthSchema.safeParse(pick(FIELDS.depth)).data ?? "thread";
    const lasts = shareLastsSchema.safeParse(pick(FIELDS.lasts)).data ?? "until-removed";
    const at = this.options.now();
    this.store.add({
      scope: offer.scope,
      // A person reads the kept name, in Settings and on the page, so it is worded now.
      forWhom: typed || offer.forWhom || m.shareSomeoneOutside(),
      depth,
      endsAt: shareEndsAt(lasts, at),
      at,
    });
    // A listener that cannot start says why on Copy link, which tries again.
    void this.sync().catch(() => undefined);
  }

  /** A link's address on this computer, for Copy link; starts the listener if it was not. */
  async link(id: string): Promise<string> {
    const link = this.store.get(id);
    if (!link) throw new Error("No share link has that id.");
    await this.sync();
    const port = this.server.port ?? this.options.port ?? SHARE_LINKS_PORT;
    return `http://127.0.0.1:${port}${shareLinkPath(link.key)}`;
  }

  /** Ends a link at once. */
  async remove(id: string): Promise<ShareLinksView> {
    if (!this.store.remove(id)) throw new Error("No share link has that id.");
    await this.sync();
    return this.view();
  }

  private live(link: ShareLinkRecord): boolean {
    return link.endsAt === null || this.options.now() < link.endsAt;
  }

  private linkView(link: ShareLinkRecord): ShareLinkView {
    const scope: ShareLinkView["scope"] =
      link.scope.kind === "project"
        ? {
            kind: "project",
            projectId: link.scope.projectId,
            key: this.options.projects.get(link.scope.projectId)?.key ?? "",
            name: this.options.projects.get(link.scope.projectId)?.name ?? "",
          }
        : {
            kind: "cards",
            cards: link.scope.cards.map((id) => ({
              id,
              title: this.options.reads.cardHead(id)?.title ?? "",
            })),
          };
    return {
      id: link.id,
      forWhom: link.forWhom,
      scope,
      depth: link.depth,
      createdAt: link.createdAt,
      endsAt: link.endsAt,
      ended: !this.live(link),
      opens: link.opens,
      lastOpenedAt: link.lastOpenedAt,
    };
  }

  /** The host's share card: exactly what the link would show, and the captain's three choices. */
  private shareCard(
    offer: ShareOffer,
  ): Omit<Card, "author" | "priority" | "status" | "createdAt" | "replies"> {
    const arg = JSON.stringify(offer);
    const id = `app-share-${createHash("sha256").update(JSON.stringify(offer.scope)).digest("hex").slice(0, 16)}`;
    let titleSaid: Said;
    let shows: string;
    if (offer.scope.kind === "project") {
      const project = this.options.projects.get(offer.scope.projectId);
      const name = project ? `${project.name} (${project.key})` : offer.scope.projectId;
      titleSaid = said("shareCardTitleProject", { name: project?.name ?? name });
      shows = saidMark(said("shareCardShowsProject", { name }), "p");
    } else {
      const titles = offer.scope.cards.map(
        (cardId) => this.options.reads.cardHead(cardId)?.title ?? cardId,
      );
      titleSaid = said("shareCardTitleCards", { count: titles.length });
      const listed = titles
        .slice(0, ALL_CARDS_SHOWN)
        .map((title) => `<li>${escapeCardText(title)}</li>`)
        .join("");
      const more =
        titles.length > ALL_CARDS_SHOWN
          ? saidMark(said("shareCardShowsMore", { count: titles.length - ALL_CARDS_SHOWN }), "p")
          : "";
      shows = `${saidMark(said("shareCardShowsCards"), "p")}<ul>${listed}</ul>${more}`;
    }
    const createSaid = said("shareCardCreate");
    const notNowSaid = said("shareCardNotNow");
    const depths: { value: ShareDepth; said: Said }[] = [
      { value: "thread", said: said("shareCardDepthThread") },
      { value: "card", said: said("shareCardDepthCard") },
      { value: "titles", said: said("shareCardDepthTitles") },
    ];
    const lasts: { value: ShareLasts; said: Said }[] = [
      { value: "until-removed", said: said("shareCardLastsUntilRemoved") },
      { value: "day", said: said("shareCardLastsDay") },
      { value: "week", said: said("shareCardLastsWeek") },
      { value: "month", said: said("shareCardLastsMonth") },
    ];
    return {
      id,
      title: englishOf(titleSaid),
      meta: FIRSTMATE_CARD_META,
      body: [
        `${cardWordsMark([titleSaid, createSaid, notNowSaid])}${saidMark(said("shareCardLead"), "p")}`,
        // i18n-exempt: markup attributes, never shown
        `<div class="inf-panel" data-share-shows="" style="margin-bottom: var(--space-3)">${shows}${saidMark(said("shareCardNever"), "p", 'class="inf-muted" style="margin-bottom: 0"')}</div>`,
        `<p><label>${saidMark(said("shareCardFor"))} <input type="text" name="${FIELDS.forWhom}" value="${escapeCardText(offer.forWhom ?? "")}" required></label></p>`,
        choices(said("shareCardDepth"), FIELDS.depth, depths, "thread"),
        choices(said("shareCardLasts"), FIELDS.lasts, lasts, "until-removed"),
        saidMark(said("shareCardReach"), "p", 'class="inf-muted"'),
      ].join("\n"),
      actions: [
        {
          id: "create",
          label: englishOf(createSaid),
          variant: "primary",
          default: true,
          effect: { kind: "host", op: "create-share-link", arg },
        },
        {
          id: "not-now",
          label: englishOf(notNowSaid),
          variant: "ghost",
          effect: { kind: "host", op: "decline-share-link", arg },
        },
      ],
    };
  }
}

function choices(
  legend: Said,
  name: string,
  options: readonly { value: string; said: Said }[],
  checked: string,
): string {
  const labels = options
    .map(
      (option) =>
        `<label style="margin: 0"><input type="radio" name="${name}" value="${option.value}"${option.value === checked ? " checked" : ""}> ${saidMark(option.said)}</label>`,
    )
    .join("");
  // The frame's stacked-option gap would lower every option after the first on a shared line.
  return `<fieldset data-inf-options-only><legend>${saidMark(legend)}</legend><div class="inf-row" style="flex-wrap: wrap; gap: var(--space-1) var(--space-4)">${labels}</div></fieldset>`;
}

function offerOf(arg: string | undefined): ShareOffer | undefined {
  if (!arg) return undefined;
  try {
    return shareOfferSchema.safeParse(JSON.parse(arg)).data;
  } catch {
    return undefined;
  }
}
