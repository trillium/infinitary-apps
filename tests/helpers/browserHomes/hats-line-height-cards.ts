import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import type { HomeRead } from "../browserFreshHome";

const CARD_ID = "card-hats-line-height-body";

/** The card's thread, empty until the captain replies, read when the card shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [CARD_ID]]];

/**
 * A lone note of the first mate's whose body is one paragraph that wraps over
 * several lines and a drawing whose words fill a box of their own, one line
 * at the body's spacing and one at the type token's, with Line height for
 * hats on, as a fresh install has it: every other browser home saves it off
 * (tests/helpers/browserFreshHome.ts).
 */
export default function seed(
  userDataDir: string,
  { title, paragraph, drawing }: { title: string; paragraph: string; drawing: [string, string] },
): void {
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
      body: [
        `<p>${paragraph}</p>`,
        `<figure aria-label="${drawing[0]}"><svg viewBox="0 0 320 64" width="320" height="64">`,
        `<foreignObject x="0" y="0" width="320" height="64">`,
        `<div>${drawing[0]}</div><div style="line-height: var(--leading-tight)">${drawing[1]}</div>`,
        "</foreignObject></svg></figure>",
      ].join(""),
      actions: [],
      status: "ready",
      createdAt: 1000,
    });
  } finally {
    db.close();
  }
}
