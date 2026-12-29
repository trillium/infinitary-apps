import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

const CARDS = ["card-room-zen-long", "card-room-zen-other"];

export const asked: HomeRead[] = CARDS.map((id) => ["inf:cards:thread", [id]]);

/** A long card of prose and a second card, so the page arrows have a card to turn to. */
export default function seed(
  userDataDir: string,
  { title, body }: { title: string; body: string },
): void {
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    CARDS.forEach((id, at) => {
      cards.upsert({
        id,
        author: "firstmate",
        meta: "firstmate",
        priority: 30 - at,
        title: at === 0 ? title : `${title}, again`,
        body: at === 0 ? body : "<p>A short second card.</p>",
        actions: [
          { id: "later", label: "Save for later", variant: "secondary" },
          { id: "go", label: "Approve", variant: "primary", default: true },
        ],
        status: "ready",
        createdAt: 1000 + at,
      });
    });
  } finally {
    db.close();
  }
}
