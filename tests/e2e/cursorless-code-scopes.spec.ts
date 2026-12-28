import { expect, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody, cardBodyElement } from "./frames";
import { launchApp } from "./launch";
import { showCard } from "./stack";
import { hatInside, talonClient } from "./talonRequest";

/**
 * Cursorless's language scopes on a card's code (docs/hats.md, "Code scopes";
 * FORK-25's approved part code-scopes): the packaged window's own content
 * security policy lets the bundled grammars load, and "take funk" on a word of
 * a fenced block selects the whole function inside the card's page. Real window
 * keys carry the Talon client's request, as in talon-door.spec.ts.
 */

const TITLE = "Review the helper";
const FUNCTION = "function add(a) {\n  return a + 1;\n}";

function seedCard(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: "card-code-scopes",
      author: "firstmate",
      meta: "firstmate",
      title: TITLE,
      body: `<p>Here is the helper</p><pre><code class="language-ts">${FUNCTION}\n\nconst other = 1;</code></pre>`,
      actions: [{ id: "approve", label: "Approve", variant: "primary", default: true }],
      priority: 30,
      status: "ready",
      createdAt: Date.now(),
    });
  } finally {
    db.close();
  }
}

test("take funk on a word of a card's fenced code selects the whole function, with the app's own policy", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-code-scopes-");
  const temp = scratchDir("infinitary-code-scopes-tmp-");
  seedCard(userDataDir);
  const { app, page, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    hats: true,
    env: { TMPDIR: temp },
  });
  try {
    const talon = talonClient(app, temp);
    await talon.ready();
    await showCard(page, TITLE);
    const card = cardBodyElement(page, TITLE);
    await hatInside(page, card, "}");
    await talon.hatsDrawnAgain();
    await talon.take(await hatInside(page, card, "return"), { type: "namedFunction" });
    await expect
      .poll(() =>
        cardBody(page, TITLE)
          .locator("body")
          .evaluate(() => String(window.getSelection()).replaceAll("\n\n", "\n")),
      )
      .toBe(FUNCTION);
  } finally {
    await close();
  }
});
