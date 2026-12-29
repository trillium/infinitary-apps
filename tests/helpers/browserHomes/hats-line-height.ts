import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "card-hats-line-height";

/** The card's thread, empty until the captain replies, read when the card shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [CARD_ID]]];

/**
 * A lone note of the first mate's, the only card on the stack, with Line
 * height for hats on, as a fresh install has it: every other browser home
 * saves it off (tests/helpers/browserFreshHome.ts).
 */
export default function seed(userDataDir: string, { title }: { title: string }): void {
  const db = openDatabase(userDataDir);
  try {
    const settings = new SettingsStore(db);
    settings.setAppearance({ ...settings.getAppearance(), hatsLineHeight: true });
    new CardStore(db).upsert({
      id: CARD_ID,
      author: "firstmate",
      meta: "firstmate",
      priority: 25,
      title,
      body: "<p>Which name should the file take?</p>",
      actions: [],
      status: "ready",
      createdAt: 1000,
    });
  } finally {
    db.close();
  }
}
