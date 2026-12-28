import { randomUUID } from "node:crypto";
import { windowAnswers } from "@core/connector/windowAnswers";
import { type Card, cardsSnapshotSchema } from "@shared/cards";
import * as m from "@shared/i18n/messages.generated";
import { z } from "zod";
import { figuresOf, pictureNamesOf } from "../shared/figures";
import type {
  ListenAct,
  ListenActResult,
  ListenCard,
  ListenFigures,
  ListenPoints,
} from "../shared/view";
import { NOTE_DONE_BUTTON } from "../shared/view";
import { listenCardOf, stageCards } from "./listenCard";
import type { Summaries } from "./summaries";

/**
 * Infinitary Listen's side of the first mate (docs/listen.md, "How it is
 * built"): the cards the window's stack shows, read and pressed over the
 * local door as the window reads and presses them, so a voice answer is
 * the captain's own click.
 */

export type Dispatch = (channel: string, args: unknown[]) => Promise<unknown>;

/** A press as the window sends it, read before anything is sent on. */
export const listenActSchema = z.strictObject({
  cardId: z.string().max(256),
  version: z.strictObject({
    offerId: z.string().max(64).optional(),
    lifecycleId: z.string().max(64).optional(),
  }),
  buttonId: z.string().max(256),
  answers: z.array(
    z.strictObject({
      name: z.string().max(256),
      values: z.array(z.string().max(4096)).max(64),
      written: z.string().max(4096).optional(),
    }),
  ),
});

export class ListenHome {
  private cards: Card[] = [];

  constructor(
    private readonly dispatch: Dispatch,
    private readonly summaries: Summaries,
    private readonly language: () => string,
  ) {}

  /** Takes a pushed or read snapshot; false when it is not one, which leaves the last. */
  take(snapshot: unknown): boolean {
    const read = cardsSnapshotSchema.safeParse(snapshot);
    if (!read.success) return false;
    this.cards = stageCards(read.data);
    return true;
  }

  async read(): Promise<void> {
    this.take(await this.dispatch("inf:cards:list", []));
  }

  views(): ListenCard[] {
    return this.cards.map(listenCardOf);
  }

  private card(id: string): Card | undefined {
    return this.cards.find((one) => one.id === id);
  }

  async points(cardId: string): Promise<ListenPoints> {
    const card = this.card(cardId);
    if (!card) return { points: [], source: "outline" };
    return this.summaries.pointsOf(
      card,
      card.actions.map((one) => one.label),
      this.language(),
    );
  }

  async figures(cardId: string): Promise<ListenFigures> {
    const card = this.card(cardId);
    if (!card) return { html: "", count: 0 };
    const pictures = new Map<string, string>();
    for (const name of pictureNamesOf(card.body)) {
      try {
        const read = (await this.dispatch("inf:cards:picture", [name])) as {
          contentType: string;
          data: string;
        };
        pictures.set(name, `data:${read.contentType};base64,${read.data}`);
      } catch {
        // A picture the home no longer holds is left out of the figure, as figuresOf leaves any without bytes.
      }
    }
    return figuresOf(card.body, pictures, card.risk);
  }

  /**
   * Presses a button, or a note's own. A request the first mate cannot take,
   * or one it fails with an error rather than a refusal, answers in that
   * error's words, so the captain hears why and every word still works.
   */
  async act(press: ListenAct): Promise<ListenActResult> {
    try {
      return await this.press(press);
    } catch (error) {
      return { refusal: error instanceof Error ? error.message : String(error) };
    }
  }

  private async press(press: ListenAct): Promise<ListenActResult> {
    const card = this.card(press.cardId);
    if (!card) return { refusal: m.listenSaysGone() };
    const submission = { id: `listen-${randomUUID()}`, ...press.version };
    if (press.buttonId === NOTE_DONE_BUTTON) {
      if (card.actions.length > 0) return { refusal: m.listenSaysGone() };
      await this.dispatch("inf:cards:note-done", [card.id, submission]);
      return { ok: true };
    }
    const button = card.actions.find((one) => one.id === press.buttonId);
    const view = listenCardOf(card).choices.find((one) => one.id === press.buttonId);
    if (!button || !view) return { refusal: m.listenSaysGone() };
    if (view.windowOnly) return { refusal: m.listenSaysWindowOnly({ label: button.label }) };
    const read = windowAnswers(card, press.answers, undefined);
    if ("refusal" in read) return { refusal: read.refusal };
    if (button.default && read.missing.length > 0) return { refusal: m.listenSaysFirstAnswer() };
    const result = (await this.dispatch("inf:cards:act", [
      card.id,
      button.id,
      "chrome",
      read.answers.length > 0 ? { answers: read.answers } : null,
      submission,
    ])) as { refusal?: string };
    return result.refusal ? { refusal: result.refusal } : { ok: true };
  }
}
