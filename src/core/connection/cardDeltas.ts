import { CARDS_DELTA_CHANNEL } from "@shared/connection";
import { isPhoneSystem } from "@shared/deviceNames";
import { contractChange, listsChange } from "./contractChanges";
import type { ViewHello } from "./viewHello";

/** The change a view lists in its hello to be sent card lists as what changed (`card-deltas.md`). */
export const CARD_DELTAS_CHANGE = contractChange("card-deltas");

/**
 * Whether a view turns a delta back into the whole list. Only a window does (`HomeLink`). A phone
 * is sent the list whole, and so is a paired browser, whose page drops a delta though its hello
 * lists every change of the home that served it.
 */
export const readsCardDeltas = (hello: ViewHello, browser: boolean | undefined): boolean =>
  !browser && !isPhoneSystem(hello.system) && listsChange(hello.changes, CARD_DELTAS_CHANGE);

/** The whole card list's channel. */
export const CARDS_CHANNEL = "inf:cards";

export { CARDS_DELTA_CHANNEL };

/** What changed in the card list since the card push numbered `after`. */
export type CardsDelta = {
  after: number;
  order: string[];
  changed: unknown[];
};

// Read by hand, not parsed against the card schema, which would strip a field this build does not know.
function readDelta(payload: unknown): CardsDelta | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;
  const { after, order, changed } = payload as Record<string, unknown>;
  if (typeof after !== "number" || !Array.isArray(order) || !Array.isArray(changed))
    return undefined;
  if (!order.every((id) => typeof id === "string")) return undefined;
  return { after, order: order as string[], changed };
}

const cardIdOf = (card: unknown): string | undefined =>
  typeof card === "object" && card !== null && typeof (card as { id?: unknown }).id === "string"
    ? (card as { id: string }).id
    : undefined;

/**
 * The card list a view holds, as the home last wrote it to this connection:
 * each card as its own JSON text, so a card that did not change is known by
 * its text and never sent again.
 */
export class CardsWritten {
  private cards = new Map<string, string>();
  private at: number | undefined;

  /** A whole list written as the push numbered `seq`: the base the next delta follows. */
  whole(seq: number, list: readonly unknown[]): void {
    this.cards = new Map();
    for (const card of list) {
      const id = cardIdOf(card);
      if (id !== undefined) this.cards.set(id, JSON.stringify(card));
    }
    this.at = seq;
  }

  /**
   * The delta that takes the held list to `list` as the push numbered
   * `seq`, or undefined when no whole list was written yet or a card has no
   * id, in which case the whole list goes.
   */
  delta(seq: number, list: readonly unknown[]): CardsDelta | undefined {
    if (this.at === undefined) return undefined;
    const next = new Map<string, string>();
    const order: string[] = [];
    const changed: unknown[] = [];
    for (const card of list) {
      const id = cardIdOf(card);
      if (id === undefined) return undefined;
      const text = JSON.stringify(card);
      order.push(id);
      next.set(id, text);
      if (this.cards.get(id) !== text) changed.push(card);
    }
    const delta = { after: this.at, order, changed };
    this.cards = next;
    this.at = seq;
    return delta;
  }
}

/** The card list a device holds from the pushes it read, and the delta it applies to it. */
export class CardsHeld {
  private cards = new Map<string, unknown>();
  private at: number | undefined;

  /** A whole list pushed as `seq`. */
  whole(seq: number, list: unknown): void {
    this.cards = new Map();
    this.at = undefined;
    if (!Array.isArray(list)) return;
    for (const card of list) {
      const id = cardIdOf(card);
      if (id !== undefined) this.cards.set(id, card);
    }
    this.at = seq;
  }

  /**
   * The whole list after a delta pushed as `seq`, or undefined when the delta
   * does not follow the push held or names a card not held: the caller drops
   * the connection so a whole list comes.
   */
  apply(seq: number, payload: unknown): unknown[] | undefined {
    const delta = readDelta(payload);
    if (!delta || this.at === undefined || delta.after !== this.at) return undefined;
    const changed = new Map<string, unknown>();
    for (const card of delta.changed) {
      const id = cardIdOf(card);
      if (id === undefined) return undefined;
      changed.set(id, card);
    }
    const list: unknown[] = [];
    for (const id of delta.order) {
      const card = changed.get(id) ?? this.cards.get(id);
      if (card === undefined) return undefined;
      list.push(card);
    }
    this.cards = new Map(delta.order.map((id, index) => [id, list[index]]));
    this.at = seq;
    return list;
  }
}
