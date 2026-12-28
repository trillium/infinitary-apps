import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "card-cursorless-scout-find";

/** The card's thread, read when the card shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [CARD_ID]]];

/** One decision of the first mate's, the only card on the stack. */
export default function seed(userDataDir: string, { title }: { title: string }): void {
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: CARD_ID,
      author: "firstmate",
      meta: "first mate",
      priority: 30,
      title,
      body: "<p>Ship the change today?</p>",
      status: "ready",
      createdAt: Date.now(),
      actions: [{ id: "approve", label: "Approve", variant: "primary", default: true }],
    });
  } finally {
    db.close();
  }
}
