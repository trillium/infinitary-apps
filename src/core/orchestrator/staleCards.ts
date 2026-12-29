import type { Card } from "@shared/cards";
import { noLongerAppliesLine, type StaleFact, withStaleMark } from "@shared/staleCards";
import type { CardEvidence } from "./cardEvidence";
import type { CardResolutions } from "./cardResolutions";
import type { CardServiceHost } from "./cardStackTypes";
import type { CardStage } from "./cardStage";
import type { EndedCards } from "./endedCards";

/**
 * The card stack's side of the stale card check (docs/stale-cards.md): what
 * ending a card whose ask no longer applies, and marking one the check could
 * not judge, write. The card service is the only caller. The check itself
 * (`src/core/decisions/staleCardCheck.ts`) decides; nothing here judges.
 */
export class StaleCards {
  constructor(
    private readonly host: CardServiceHost,
    private readonly cards: Map<string, Card>,
    private readonly stage: CardStage,
    private readonly evidence: CardEvidence,
    private readonly ended: EndedCards,
    private readonly resolutions: CardResolutions,
    private readonly seams: {
      drop: (id: string) => void;
      left: (card: Card) => void;
      snapshot: () => Card[];
      scheduleBroadcast: () => void;
    },
  ) {}

  /** The open cards as their authors last wrote them. */
  open(): Card[] {
    return [...this.cards.values()];
  }

  get(id: string): Card | undefined {
    return this.cards.get(id);
  }

  /** When the card's words were last written: its newest revision, else its first writing. */
  lastRevisionAt(card: Card): number {
    const history = this.host.cardStore.history(card.id);
    return Math.max(card.createdAt, history.at(-1)?.replacedAt ?? 0);
  }

  /**
   * End the card in place: its row resolves as a withdrawal (so its task's
   * gate lifts), and a card the captain had seen stays on the stack as an
   * ended card with the app's line and one Close. False when the card is
   * gone or no longer the version the check judged; otherwise whether the
   * captain's stack kept it.
   */
  end(expected: Card, fact: StaleFact): false | { kept: boolean } {
    const card = this.cards.get(expected.id);
    if (!card || !sameVersion(card, expected)) return false;
    const shown = this.seams.snapshot().find((entry) => entry.id === card.id);
    const line = noLongerAppliesLine(fact);
    let observation: string | undefined;
    let kept: Card | undefined;
    this.host.tasks.together(() => {
      this.host.cardStore.resolve(card.id, "no-longer-applies");
      kept = this.ended.end(
        shown,
        card.author === "firstmate" ? "firstmate" : "crewmate",
        undefined,
        this.host.now(),
        false,
        line,
      );
      observation = this.evidence.noteExit(card, "host", "host", {
        reason: "host-withdrawal",
        note: line.line,
      });
    });
    this.seams.drop(card.id);
    this.ended.hold(card.id, kept);
    this.resolutions.record(
      card,
      { how: "author-withdrawal", action: "closed" },
      "host",
      undefined,
      observation,
    );
    this.seams.left(card);
    this.seams.scheduleBroadcast();
    return { kept: kept !== undefined };
  }

  /**
   * One line at the top of the card's body saying what changed and when;
   * the buttons stay. A revision by its author replaces the body and so
   * clears it. False when the card is gone or changed since the check read it.
   */
  mark(expected: Card, fact: StaleFact): boolean {
    const card = this.cards.get(expected.id);
    if (!card || !sameVersion(card, expected)) return false;
    const marked = (one: Card): Card => ({ ...one, body: withStaleMark(one.body, fact) });
    const next = marked(card);
    if (next.body === card.body) return false;
    this.cards.set(card.id, next);
    this.host.cardStore.upsert(next);
    const { shown } = this.stage.of(next);
    if (shown) this.stage.hold(next, { shown: marked(shown) });
    this.seams.scheduleBroadcast();
    return true;
  }
}

function sameVersion(a: Card, b: Card): boolean {
  return a.offerId === b.offerId && a.body === b.body && a.title === b.title;
}
