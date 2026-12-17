import { randomBytes } from "node:crypto";
import {
  CARD_PAGE_FIRSTMATE_ASKER,
  CARD_PAGE_LIFETIME_MS,
  CARD_PAGE_MAX_LIVE,
  cardPageNoteId,
  type GatherCardsInput,
} from "@shared/cardPages";
import type { Card } from "@shared/cards";
import { askingView } from "../askedFromAView";
import { appTool } from "../axi/appToolWords";
import { tokenMatches } from "../connection/webDoor";
import { cardPageNote } from "./cardPageNote";
import type { CardPage, CardPageStore } from "./cardPageStore";

/** What the page needs to know of a card in the store: its title and whether it is closed. */
export type CardLook = { title: string; closed: boolean };

/**
 * Where the page itself is served (the page's own part, `docs/card-pages.md`):
 * the address that carries a page's key, for the captain's own window or phone.
 * Absent until a listener is wired, and the note then offers no Open the page.
 */
export type CardPageServer = {
  address(pageId: string, key: string): string | undefined;
  /** Told how many pages are up, so it listens only while one is. */
  sync?(live: number): void;
  /** Whether it listens anywhere another device can reach. */
  reachesOtherDevices?(): boolean;
};

export type CardPagesOptions = {
  store: CardPageStore;
  look: (cardId: string) => CardLook | undefined;
  raise: (card: Omit<Card, "author" | "priority" | "status" | "createdAt" | "replies">) => void;
  withdraw: (cardId: string, reason: string) => void;
  now: () => number;
};

export type GatherAnswer =
  | {
      ok: true;
      pageId: string;
      revised: boolean;
      kept: string[];
      refused: { id: string; reason: string }[];
    }
  | { ok: false; text: string };

/**
 * The curated pages (`docs/card-pages.md`): checks the ids an agent named,
 * keeps the page, raises its one host note, and ends it when every card on it
 * is closed, after 7 days, or at the captain's End the page. The key never
 * leaves `CardPageStore` except through `address`, the press's own answer.
 */
export class CardPages {
  private server: CardPageServer | undefined;
  /** The closed cards each live note last drew, so a card closing redraws the note once. */
  private drawn = new Map<string, string>();

  constructor(private readonly options: CardPagesOptions) {}

  /** The page part's listener, once it is serving; the notes already up are drawn again with or without Open the page. */
  serveWith(server: CardPageServer | undefined): void {
    this.server = server;
    server?.sync?.(this.options.store.live().length);
    for (const page of this.options.store.live()) this.draw(page);
  }

  /** The live page a request names, only when its key is the page's own. */
  held(pageId: string, key: string): CardPage | undefined {
    const expected = this.options.store.addressKey(pageId);
    if (!expected || !tokenMatches(key, expected)) return undefined;
    return this.options.store.get(pageId);
  }

  /** Runs `next`, then the sweep: the stack's change hook for the pages, which a failed write must never fail. */
  alongside(next: () => void): () => void {
    return () => {
      next();
      try {
        this.sweep();
      } catch (caught) {
        // i18n-exempt: a log line
        console.warn("[infinitary] card pages: the sweep failed", caught);
      }
    };
  }

  gather(asker: string | undefined, input: GatherCardsInput): GatherAnswer {
    if (!this.server) {
      // i18n-exempt: served to the model, never shown to a person
      return {
        ok: false,
        text: `No page made: the captain's private page is not being served yet, so a note could not open it. Show the cards with ${appTool("emit_card")} for now.`,
      };
    }
    const taskId = asker ?? CARD_PAGE_FIRSTMATE_ASKER;
    const kept: string[] = [];
    const refused: { id: string; reason: string }[] = [];
    for (const id of new Set(input.cardIds)) {
      if (this.options.look(id)) kept.push(id);
      // i18n-exempt: served to the model, never shown to a person
      else refused.push({ id, reason: "unknown card" });
    }
    if (kept.length === 0) {
      // i18n-exempt: served to the model, never shown to a person
      return {
        ok: false,
        text: `No page made: ${refused.map((entry) => `${entry.id} is an unknown card`).join("; ")}. Use the ids ${appTool("emit_card")} returned, or the ids ${appTool("tasks")} lists for a card.`,
      };
    }
    if (kept.every((id) => this.options.look(id)?.closed)) {
      // i18n-exempt: served to the model, never shown to a person
      return {
        ok: false,
        text: "No page made: every card named is already closed, so there is nothing left for the captain to decide.",
      };
    }
    const ids = [...kept].sort().join("\n");
    const same = this.options.store
      .live()
      .find((page) => page.taskId === taskId && [...page.cardIds].sort().join("\n") === ids);
    const why = input.why?.replace(/\s+/g, " ").trim() || undefined;
    let page: CardPage;
    if (same) {
      this.options.store.revise(same.id, { title: input.title, why });
      page = this.options.store.get(same.id) ?? same;
    } else {
      if (this.options.store.live().length >= CARD_PAGE_MAX_LIVE) {
        // i18n-exempt: served to the model, never shown to a person
        return {
          ok: false,
          text: `No page made: ${CARD_PAGE_MAX_LIVE} card pages are already up, the most at once. One ends when the captain presses End the page on its note, when every card on it is closed, or after 7 days. Show these cards with ${appTool("emit_card")} for now.`,
        };
      }
      page = this.options.store.create({
        id: `pg-${randomId()}`,
        title: input.title,
        ...(why ? { why } : {}),
        cardIds: kept,
        taskId,
        madeAt: this.options.now(),
      });
    }
    this.server?.sync?.(this.options.store.live().length);
    this.draw(page);
    return {
      ok: true,
      pageId: page.id,
      revised: same !== undefined,
      kept,
      refused,
    };
  }

  /** A card's title in the store, for a page that cannot draw it now. */
  title(cardId: string): string | undefined {
    return this.options.look(cardId)?.title;
  }

  /**
   * Whether the view asking now could not open an address: with loopback alone
   * listening, only this computer's own window can.
   */
  unreachable(): boolean {
    return askingView() !== undefined && this.server?.reachesOtherDevices?.() === false;
  }

  /** The press of Open the page: the address for the pressing view, or nothing. */
  open(pageId: string): string | undefined {
    const key = this.options.store.addressKey(pageId);
    const address = key ? this.server?.address(pageId, key) : undefined;
    // A press closes the note it was on; the page is still up, so its note comes back.
    const page = this.options.store.get(pageId);
    if (page && page.endedAt === undefined)
      setImmediate(() => this.live(pageId) && this.draw(page));
    return address;
  }

  /** The press of End the page. */
  end(pageId: string): void {
    this.finish(pageId, "ended");
  }

  /** Ends each page that has run out, and redraws the note of one whose cards closed. */
  sweep(): void {
    // Told on every sweep, so a tailnet address that appears later is listened on.
    this.server?.sync?.(this.options.store.live().length);
    const now = this.options.now();
    for (const page of this.options.store.live()) {
      const closed = page.cardIds.filter((id) => this.options.look(id)?.closed !== false);
      // i18n-exempt: the reasons are kept on the record, in English
      if (closed.length === page.cardIds.length) this.finish(page.id, "every card closed");
      // i18n-exempt: the reasons are kept on the record, in English
      else if (now - page.madeAt >= CARD_PAGE_LIFETIME_MS) this.finish(page.id, "7 days passed");
      else if (this.drawn.get(page.id) !== closed.join("\n")) this.draw(page);
    }
  }

  private live(pageId: string): boolean {
    return this.options.store.get(pageId)?.endedAt === undefined;
  }

  private finish(pageId: string, reason: string): void {
    if (!this.options.store.end(pageId, this.options.now())) return;
    this.drawn.delete(pageId);
    this.options.withdraw(cardPageNoteId(pageId), reason);
    this.server?.sync?.(this.options.store.live().length);
  }

  private draw(page: CardPage): void {
    const cards = page.cardIds.map((id) => ({ id, ...this.options.look(id) }));
    const closed = cards.filter((card) => card.closed !== false).map((card) => card.id);
    this.drawn.set(page.id, closed.join("\n"));
    this.options.raise(cardPageNote(page, cards, { canOpen: this.server !== undefined }));
  }
}

function randomId(): string {
  return randomBytes(6).toString("hex");
}
