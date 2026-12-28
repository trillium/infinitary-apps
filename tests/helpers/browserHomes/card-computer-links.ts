import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "card-computer-links";

/** The card's thread, read when it shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [CARD_ID]]];

/** What the card-computer-links test's story reads back: the card's title, its body's words and its thread's two lines. */
type Input = { title: string; body: string; answer: string; reply: string };

/**
 * A card the first mate raised about a preview a crewmate serves on one of
 * the person's computers, its body, the captain's question and the first
 * mate's answer naming computers by their short names and ports.
 */
export default function seed(userDataDir: string, { title, body, answer, reply }: Input): void {
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    cards.upsert({
      id: CARD_ID,
      author: "firstmate",
      meta: "firstmate",
      priority: 30,
      title,
      body: `<p>${body}</p>`,
      status: "ready",
      createdAt: Date.now(),
      actions: [],
    });
    cards.appendMessage({ cardId: CARD_ID, who: "captain", text: reply });
    cards.appendMessage({ cardId: CARD_ID, who: "firstmate", text: answer });
  } finally {
    db.close();
  }
}
