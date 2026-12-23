import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { SettingsStore } from "../../../src/core/storage/settingsStore";
import { seedAccountRegistry, seedAccountStore } from "../../e2e/accountFixtures";
import type { HomeRead } from "../browserFreshHome";

type Input = {
  account: { id: string; label: string };
  card: { title: string; body: string; message: string };
};

const CARD_ID = "anon-overlay-1";

/** The card's thread, read when it shows. */
export const asked: HomeRead[] = [["inf:cards:thread", [CARD_ID]]];

/**
 * A home in anon mode, as it ships, that keeps a Codex account named by its
 * address, and a decision from the first mate naming that account in its
 * title, its body and its thread.
 */
export default function seed(userDataDir: string, { account, card }: Input): void {
  seedAccountStore(userDataDir, "openai-codex", account.id);
  seedAccountRegistry(userDataDir, [
    {
      id: account.id,
      providerId: "openai-codex",
      kind: "subscription_oauth",
      label: account.label,
      enabled: true,
      createdAt: 1,
    },
  ]);
  const db = openDatabase(userDataDir);
  try {
    // Every browser home saves anon mode off before its seed (browserFreshHome.ts).
    new SettingsStore(db).setAnonMode(true);
    const cards = new CardStore(db);
    cards.upsert({
      id: CARD_ID,
      author: "firstmate",
      meta: "firstmate",
      priority: 50,
      title: card.title,
      body: card.body,
      status: "ready",
      createdAt: 1,
      actions: [
        { id: "later", label: "Not now", variant: "secondary" },
        { id: "go", label: "Move it", variant: "primary", default: true },
      ],
    });
    cards.appendMessage({ cardId: CARD_ID, who: "firstmate", text: card.message });
  } finally {
    db.close();
  }
}
