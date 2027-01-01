import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import type { HomeRead } from "../browserFreshHome";

/** Two long decisions, so the stage has a pager under the maximized card. */
export const asked: HomeRead[] = [
  ["inf:cards:thread", ["card-room"]],
  ["inf:cards:thread", ["card-other"]],
];

export default function seed(
  userDataDir: string,
  { titles, parts }: { titles: [string, string]; parts: number },
): void {
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    const body = Array.from(
      { length: parts },
      (_, n) =>
        `<p data-part="${n + 1}">Part ${n + 1}. The first plan ships the login fix on Tuesday, and the second waits a week for the billing review so both land together.</p>`,
    ).join("");
    for (const [at, id] of ["card-room", "card-other"].entries())
      store.upsert({
        id,
        author: "firstmate",
        meta: "firstmate",
        priority: 30 - at,
        title: titles[at] ?? "",
        body,
        actions: [
          { id: "later", label: "Save for later", variant: "secondary" },
          { id: "go", label: "Approve", variant: "primary", default: true },
        ],
        status: "ready",
        createdAt: 1000 + at,
      });
  } finally {
    db.close();
  }
}
