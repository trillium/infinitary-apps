import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import { TaskService } from "../../../src/core/tasks/taskService";
import type { HomeRead } from "../browserFreshHome";

const CARDS = [
  "card-zen-long",
  "card-zen-short",
  ...Array.from({ length: 14 }, (_, at) => `card-zen-more-${at}`),
];

export const asked: HomeRead[] = CARDS.map((id) => ["inf:cards:thread", [id]]);

const ROUNDS = 40;

type Input = { title: string; body: string; shortTitle: string; ask: string; reply: string };

/**
 * A long card of prose, a short one that ends at its words, fourteen more so the list is taller than the room
 * beside the card, and forty finished turns: the last turn has a round whose lane Zen gives back, and the conversation overflows its column.
 */
export default function seed(
  userDataDir: string,
  { title, body, shortTitle, ask, reply }: Input,
): void {
  const db = openDatabase(userDataDir);
  try {
    const settings = new SettingsStore(db);
    const start = Date.now() - 60_000;
    settings.setFirstRun({ welcomedAt: start, welcomeState: "consumed", firstTurnAt: start });
    const tasks = new TaskService({ db, strict: true });
    // Enough rounds that the conversation's own card is taller than the room beside the card.
    for (let at = 0; at < ROUNDS; at++) {
      const id = `ask-zen-${at}`;
      tasks.capture.openAsk({ id, text: `${ask} (${at})`, at: start - (ROUNDS - at) * 1000 });
      tasks.capture.setAskReply(id, { text: reply, eligibility: "completed" });
      tasks.capture.closeAsk(id, "closed");
    }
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
