import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "card-hats-take-from-search";

/** The card's thread, empty until the captain replies, read when the card shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [CARD_ID]]];

/** A lone note of the first mate's whose body is one paragraph, whose words wear hats through its page. */
export default function seed(
  userDataDir: string,
  { title, paragraph }: { title: string; paragraph: string },
): void {
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: CARD_ID,
      author: "firstmate",
      meta: "firstmate",
      priority: 25,
      title,
      body: `<p>${paragraph}</p>`,
      actions: [],
      status: "ready",
      createdAt: 1000,
    });
  } finally {
    db.close();
  }
}
