import type { Card } from "@shared/cards";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import {
  BROWSER_ID,
  BROWSER_TITLE,
  MIC_ID,
  MIC_TITLE,
  PLAIN_ID,
  PLAIN_TITLE,
} from "../../fixtures/fork_screenSteps";
import type { HomeRead } from "../browserFreshHome";

const MIC_PANE = "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone";

/** Each card's thread, which the window reads when the card shows. */
export const asked: HomeRead[] = [PLAIN_ID, BROWSER_ID, MIC_ID].map(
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

/**
 * Three open cards like the captain's stack: one question that needs no
 * screen, a GitHub sign-in in the task browser (marked as the host marks a
 * hand-off) and the microphone switch on the MacBook that a crewmate marked.
 * The browser card is older, so only where puts the MacBook card first.
 */
export default function seed(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    const now = Date.now();
    cards.upsert(base(PLAIN_ID, PLAIN_TITLE, now - 3_000));
    cards.upsert({
      ...base(BROWSER_ID, BROWSER_TITLE, now - 2_000),
      screenStep: {
        where: "task browser",
        kind: "sign-in",
        open: "https://github.com/login",
        whyOnlyYou: "Only you know the GitHub password",
      },
    });
    cards.upsert({
      ...base(MIC_ID, MIC_TITLE, now - 1_000),
      screenStep: {
        where: "MacBook",
        kind: "privacy-switch",
        open: MIC_PANE,
        whyOnlyYou: "macOS only takes this switch from your own click",
      },
    });
  } finally {
    db.close();
  }
}
