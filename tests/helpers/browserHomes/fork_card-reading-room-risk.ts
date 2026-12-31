import type { RiskAssessment } from "@shared/risk";
import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

const CARD = "card-room-risk";

export const asked: HomeRead[] = [["inf:cards:thread", [CARD]]];

/** One long merge card with a declared risk, whose chart is chrome at the body's top. */
export default function seed(
  userDataDir: string,
  { title, body, risk }: { title: string; body: string; risk: RiskAssessment },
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
      risk,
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
