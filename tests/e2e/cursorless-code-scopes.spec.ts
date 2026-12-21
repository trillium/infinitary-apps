import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { communicationDir } from "../../src/main/commandServer/commandServerIo";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody, cardBodySelector } from "./frames";
import { launchApp } from "./launch";
import { showCard } from "./stack";
import { pressWindowKey } from "./windowKeys";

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

/** The hat over a word drawn inside the card's frame, read from where it is drawn. */
async function hatOverIn(
  page: Page,
  word: string,
): Promise<{ style: string; char: string } | null> {
  const found = await page.evaluate(
    ({ word, selector }) => {
      const box = document.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
      if (!box) return "";
      for (const hat of document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")) {
        if (hat.dataset.hatWord !== word) continue;
        const at = hat.getBoundingClientRect();
        if (
          at.left >= box.left &&
          at.right <= box.right &&
          at.top >= box.top - 12 &&
          at.bottom <= box.bottom
        )
          return hat.dataset.hat ?? "";
      }
      return "";
    },
    { word, selector: cardBodySelector(TITLE) },
  );
  const split = found.lastIndexOf("-");
  return split < 1 ? null : { style: found.slice(0, split), char: found.slice(split + 1) };
}

test("take funk on a word of a card's fenced code selects the whole function, with the app's own policy", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-code-scopes-");
  const temp = scratchDir("infinitary-code-scopes-tmp-");
  seedCard(userDataDir);
  const folder = communicationDir({ TMPDIR: temp });
  const { app, page, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    hats: true,
    env: { TMPDIR: temp },
  });
  try {
    await expect.poll(() => existsSync(folder), { timeout: 30_000 }).toBe(true);
    await showCard(page, TITLE);
    await expect.poll(async () => (await hatOverIn(page, "return"))?.char ?? "").not.toBe("");
    const hat = await hatOverIn(page, "return");
    const response = join(folder, "response.json");
    rmSync(response, { force: true });
    // Talon's client touches this file as a phrase begins; the hats drawn by then are the ones its commands name.
    writeFileSync(join(folder, "signals", "prePhrase"), "");
    const uuid = "00000000-0000-4000-8000-000000000001";
    writeFileSync(
      join(folder, "request.json"),
      JSON.stringify({
        uuid,
        commandId: "cursorless.command",
        args: [
          {
            version: 7,
            spokenForm: "take funk return",
            usePrePhraseSnapshot: true,
            action: {
              name: "setSelection",
              target: {
                type: "primitive",
                mark: { type: "decoratedSymbol", symbolColor: hat?.style, character: hat?.char },
                modifiers: [{ type: "containingScope", scopeType: { type: "namedFunction" } }],
              },
            },
          },
        ],
        returnCommandOutput: false,
        waitForFinish: true,
      }),
    );
    await pressWindowKey(app, "F17", ["meta", "shift"]);
    await expect
      .poll(() => existsSync(response) && readFileSync(response, "utf8").endsWith("\n"), {
        timeout: 30_000,
      })
      .toBe(true);
    const answer = JSON.parse(readFileSync(response, "utf8")) as { error: unknown };
    expect(answer.error).toBeNull();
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
