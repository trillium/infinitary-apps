import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { Card } from "../../../src/shared/cards";
import type { HomeRead } from "../browserFreshHome";

export const asked: HomeRead[] = [["inf:cards:thread", ["card-markers"]]];

/** The one card the section-under-screen-report test shows. */
export default function seed(
  userDataDir: string,
  input: Pick<Card, "title" | "body" | "lifecycleId" | "offerId">,
): void {
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: "card-markers",
      author: "crewmate",
      meta: "Markers",
      priority: 30,
      status: "ready",
      createdAt: Date.now(),
      actions: [{ id: "go", label: "Approve", variant: "primary", default: true }],
      ...input,
    });
  } finally {
    db.close();
  }
}
