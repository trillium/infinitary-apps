import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

const CARD = "card-room-columns";

export const asked: HomeRead[] = [["inf:cards:thread", [CARD]]];

/** One long card of headed prose, which two columns cut into screen-high pieces. */
export default function seed(
  userDataDir: string,
  { title, body }: { title: string; body: string },
): void {
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: CARD,
      author: "firstmate",
      meta: "firstmate",
      priority: 30,
      title,
      body,
      actions: [
        { id: "later", label: "Save for later", variant: "secondary" },
        { id: "go", label: "Approve", variant: "primary", default: true },
      ],
      status: "ready",
      createdAt: 1000,
    });
  } finally {
    db.close();
  }
}
