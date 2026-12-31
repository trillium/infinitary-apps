import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { SETTLE_FACTS_OPEN } from "../../../src/shared/settleFacts";
import type { HomeRead } from "../browserFreshHome";

const CARD = "card-room-strip";

export const asked: HomeRead[] = [["inf:cards:thread", [CARD]]];

/** A long settle decision with its fact strip and a thread, as the captain's screenshot shows one. */
export default function seed(userDataDir: string, { title }: { title: string }): void {
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    const body = Array.from(
      { length: 60 },
      (_, n) =>
        `<p>Part ${n + 1}. The first plan ships the login fix on Tuesday, the second a week on.</p>`,
    ).join("");
    cards.upsert({
      id: CARD,
      author: "firstmate",
      meta: "firstmate",
      priority: 30,
      title,
      body: `${body}${SETTLE_FACTS_OPEN}<span>example-project</span><span>Careful rigor</span></div>`,
      status: "ready",
      createdAt: 1000,
      actions: [
        { id: "later", label: "Not now" },
        { id: "go", label: "Send my choice", default: true, sendDraft: "Ship it" },
      ],
    });
    cards.appendMessage({ cardId: CARD, who: "captain", text: "Why does it take so long?" });
  } finally {
    db.close();
  }
}
