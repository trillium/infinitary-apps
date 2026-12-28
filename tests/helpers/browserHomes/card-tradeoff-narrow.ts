import type { CardAction } from "@shared/cards";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import type { HomeRead } from "../browserFreshHome";

const ID = "card-tradeoff-narrow";

/** The card-tradeoff-narrow test's words: the decision it shows. */
type Input = { title: string; body: string; actions: CardAction[] };

/** The card's thread, read when it shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [ID]]];

/**
 * The first mate's one decision, at the regular width the host decides for a three-column table,
 * in a window whose look draws tradeoff tables as the plane and radar (Settings, Appearance,
 * Tradeoff charts), since the plane is what lists its options when narrow.
 */
export default function seed(userDataDir: string, { title, body, actions }: Input): void {
  const db = openDatabase(userDataDir);
  try {
    const settings = new SettingsStore(db);
    settings.setAppearance({ ...settings.getAppearance(), tradeoffChart: "radar" });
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
