import type { CardAction } from "@shared/cards";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

const ID = "card-tradeoff-bars";

/** The card-tradeoff-bars test's words: the decision it shows. */
type Input = { title: string; body: string; actions: CardAction[] };

/** The card's thread, read when it shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [ID]]];

/** The first mate's one decision, in a home whose look chose no tradeoff chart drawing. */
export default function seed(userDataDir: string, { title, body, actions }: Input): void {
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: ID,
      author: "firstmate",
      meta: "firstmate",
      title,
      body,
      actions,
      priority: 30,
      status: "ready",
      createdAt: Date.now(),
    });
  } finally {
    db.close();
  }
}
