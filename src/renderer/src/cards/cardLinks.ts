import { CARD_IDS_PER_READ, cardIdsIn, type NamedCard } from "@shared/cardRefs";
import { useEffect, useMemo, useSyncExternalStore } from "react";

/**
 * Which card ids in the window's words name a card this computer keeps (the
 * design skill's "Card ids"): one store for the whole window. Every id some
 * line asks for is read with `cards.named`, up to `CARD_IDS_PER_READ` to a
 * read, and kept current while anything asks: it is read again each time the
 * computer pushes its cards. An id the computer keeps no card for is never
 * answered, so words such as `card-in-front` stay text.
 */
const wanted = new Map<string, number>();
let named = new Map<string, NamedCard>();
const answers = new Map<number, readonly NamedCard[]>();
let stops: (() => void)[] = [];
let queued = false;
let version = 0;
const listeners = new Set<() => void>();

function changed(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function rebuild(): void {
  named = new Map([...answers.values()].flat().map((card) => [card.id, card]));
  changed();
}

function stopAll(): void {
  for (const stop of stops) stop();
  stops = [];
  answers.clear();
}

/**
 * Every wanted id, read together once the current turn ends, and again each
 * time the computer's cards change. A read that answers late for ids since
 * let go, or after a newer read began, is dropped.
 */
function resubscribe(): void {
  queued = false;
  stopAll();
  const ids = [...wanted.keys()];
  if (ids.length === 0) {
    if (named.size > 0) rebuild();
    return;
  }
  let current = true;
  const read = () => {
    for (let at = 0; at < ids.length; at += CARD_IDS_PER_READ) {
      const slot = at / CARD_IDS_PER_READ;
      window.infinitary.cards
        .named(ids.slice(at, at + CARD_IDS_PER_READ))
        .then((cards) => {
          if (!current) return;
          answers.set(slot, cards);
          rebuild();
        })
        // A computer without the read answers no id, so its words stay text.
        .catch(() => {});
    }
  };
  read();
  const unsubscribe = window.infinitary.cards.onCards(read);
  stops.push(() => {
    current = false;
    unsubscribe();
  });
}

function schedule(): void {
  if (queued) return;
  queued = true;
  queueMicrotask(resubscribe);
}

export const cardIdIndex = {
  /** Asks for `ids` until the returned function lets them go. */
  watch(ids: readonly string[]): () => void {
    let added = false;
    for (const id of ids) {
      if (!wanted.has(id)) added = true;
      wanted.set(id, (wanted.get(id) ?? 0) + 1);
    }
    if (added) schedule();
    return () => {
      for (const id of ids) {
        const left = (wanted.get(id) ?? 1) - 1;
        if (left > 0) wanted.set(id, left);
        else wanted.delete(id);
      }
      if (wanted.size === 0) schedule();
    };
  },
  /** The card the computer keeps with exactly this id, as last answered, or undefined. */
  card(id: string): NamedCard | undefined {
    return named.get(id);
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  version(): number {
    return version;
  },
};

/** The ids `text` writes. */
export function useCardIds(text: string): string[] {
  const joined = useMemo(() => cardIdsIn(text).join(" "), [text]);
  return useMemo(() => (joined ? joined.split(" ") : []), [joined]);
}

/** The cards `text` names that the computer keeps, by id, kept current while it is drawn. */
export function useCardLinks(text: string): (id: string) => NamedCard | undefined {
  const ids = useCardIds(text);
  const key = ids.join(" ");
  useSyncExternalStore(cardIdIndex.subscribe, cardIdIndex.version, cardIdIndex.version);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is `ids` joined, so the list is unchanged while it holds.
  useEffect(() => (key ? cardIdIndex.watch(ids) : undefined), [key]);
  return cardIdIndex.card;
}
