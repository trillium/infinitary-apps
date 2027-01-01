import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

const CARDS = ["card-zen-long", "card-zen-short", "card-zen-third", "card-zen-fourth"];

export const asked: HomeRead[] = CARDS.map((id) => ["inf:cards:thread", [id]]);

/** A long card of prose, a short one that ends at its words, and two more so the list stands. */
export default function seed(
  userDataDir: string,
  { title, body, shortTitle }: { title: string; body: string; shortTitle: string },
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
        title: at === 0 ? title : at === 1 ? shortTitle : `${shortTitle} ${at}`,
        body: at === 0 ? body : "<p>A short card.</p>",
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
