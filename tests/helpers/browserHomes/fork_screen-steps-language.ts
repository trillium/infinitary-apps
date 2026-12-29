import type { Card } from "@shared/cards";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import {
  LONG_PLACE,
  LONG_PLACE_ID,
  LONG_PLACE_TITLE,
  SIGN_IN_ID,
  SIGN_IN_TITLE,
} from "../../fixtures/fork_screenStepsLanguage";
import type { HomeRead } from "../browserFreshHome";

/** Each card's thread, which the window reads when the card shows. */
export const asked: HomeRead[] = [SIGN_IN_ID, LONG_PLACE_ID].map(
  (id): HomeRead => ["inf:cards:thread", [id]],
);

const base = (id: string, title: string, createdAt: number): Card => ({
  id,
  author: "crewmate",
  meta: "crewmate",
  priority: 30,
  title,
  body: "<p>One step is left, and it is yours.</p>",
  actions: [{ id: "done", label: "Done", default: true }],
  status: "ready",
  createdAt,
});

/** A task browser sign-in and a step at a computer whose name runs to the 64-character limit. */
export default function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    const now = Date.now();
    cards.upsert({
      ...base(SIGN_IN_ID, SIGN_IN_TITLE, now - 2_000),
      screenStep: {
        where: "task browser",
        kind: "sign-in",
        open: "https://github.com/login",
        whyOnlyYou: "Only you know the GitHub password",
      },
    });
    cards.upsert({
      ...base(LONG_PLACE_ID, LONG_PLACE_TITLE, now - 1_000),
      screenStep: {
        where: LONG_PLACE,
        kind: "terminal",
        open: "security add-generic-password -a me -s heartbeat -w",
        whyOnlyYou: "Only you can type the key into the Keychain",
      },
    });
  } finally {
    db.close();
  }
}
