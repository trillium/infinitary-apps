import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { CardAction } from "../../../src/shared/cards";

/** One card the card-read-aloud test reads: its id, words and choices. */
type SeededCard = { id: string; title: string; body: string; actions: CardAction[] };

/** The cards the card-read-aloud test's stack holds, the one it reads first in front. */
type Input = { cards: SeededCard[] };

/** The first mate's cards a Mac window reads aloud, the first in front. */
export default function seed(userDataDir: string, { cards }: Input): void {
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    const now = Date.now();
    for (const [at, card] of cards.entries()) {
      store.upsert({
        ...card,
        author: "firstmate",
        meta: "first mate",
        priority: 30 + at,
        status: "ready",
        createdAt: now - at * 60_000,
      });
    }
  } finally {
    db.close();
  }
}
