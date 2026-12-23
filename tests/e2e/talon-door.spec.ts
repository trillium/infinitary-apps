import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { communicationDir } from "../../src/main/commandServer/commandServerIo";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody, cardBodyElement } from "./frames";
import { launchApp } from "./launch";
import { promptInput } from "./prompt";
import { readSavedData } from "./savedData";
import { clickInBody, showCard, shownEntry } from "./stack";
import { focusOn, pressWindowKey } from "./windowKeys";

/**
 * The Talon door (docs/talon-door.md; FORK-25's approved part talon-door):
 * Talon's command client writes request.json in the command server's folder
 * and presses Command-Shift-F17; the app runs the command in the window and
 * writes response.json. The folder is in a scratch temp folder, and the keys
 * are real window keys, so no Talon is needed.
 */

/**
 * Four choices that come before the leftmost button in the order ⌘1 to ⌘4
 * press, so the button a step follows is a fifth choice, which keeps its hats
 * while the four keyed choices wear none (docs/hats.md, "Where hats are left out").
 */
const KEYED_CHOICES = [
  { id: "hold", label: "Hold" },
  { id: "later", label: "Later" },
  { id: "skip", label: "Skip" },
  { id: "wait", label: "Wait", default: true },
];

/**
 * Three cards on disposable data: one with an Approve button, one with a Merge
 * button, which names a merge effect that has no task to merge, and one whose
 * button's label is two words, each the card's fifth choice.
 */
function seedCards(userDataDir: string): void {
  const db = openDatabase(userDataDir);
  try {
    const cards = new CardStore(db);
    const base = { author: "firstmate", meta: "firstmate", status: "ready", createdAt: Date.now() };
    cards.upsert({
      ...base,
      id: "card-door-approve",
      title: "Ready to ship",
      body: "<p>Ship the change?</p>",
      actions: [{ id: "approve", label: "Approve", variant: "primary" }, ...KEYED_CHOICES],
      priority: 30,
    } as never);
    cards.upsert({
      ...base,
      id: "card-door-merge",
      title: "Ready to merge",
      body: "<p>Merge the change?</p>",
      actions: [
        { id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } },
        ...KEYED_CHOICES,
      ],
      priority: 20,
    } as never);
    cards.upsert({
      ...base,
      id: "card-door-link",
      title: "Ready to publish",
      body: "<p>Send it now?</p>",
      actions: [
        { id: "publish", label: "Publish changelog", variant: "primary" },
        ...KEYED_CHOICES,
      ],
      priority: 10,
    } as never);
    cards.upsert({
      ...base,
      id: "card-door-words",
      title: "Name the export",
      body: `<p>Ship the release today</p><input type="text" name="file" aria-label="File name" value="remove this word">`,
      actions: [{ id: "approve", label: "Approve", variant: "primary", default: true }],
      priority: 5,
    } as never);
  } finally {
    db.close();
  }
}

const hats = (page: Page) => page.locator("[data-hats-overlay] [data-hat]");

/**
 * The hat over a word, read from where it is drawn. With `within`, only the hat
 * drawn over that control counts: a card's body can hold the same word.
 */
async function hatOver(
  page: Page,
  word: string,
  within?: Locator,
): Promise<{ style: string; char: string }> {
  const read = async (): Promise<string> => {
    const box = within ? await within.boundingBox() : null;
    return page.evaluate(
      ([word, box]) => {
        const all = [
          ...document.querySelectorAll<HTMLElement>(
            `[data-hats-overlay] [data-hat-word="${word}"]`,
          ),
        ];
        const over = (el: HTMLElement) => {
          if (!box) return true;
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2;
          // A hat sits just above its word, so allow it to rise over the control's top edge.
          return (
            x >= box.x &&
            x <= box.x + box.width &&
            r.top >= box.y - 24 &&
            r.top <= box.y + box.height
          );
        };
        return all.find(over)?.dataset.hat ?? "";
      },
      [word, box] as const,
    );
  };
  await expect.poll(read).not.toBe("");
  const found = await read();
  const split = found.lastIndexOf("-");
  return { style: found.slice(0, split), char: found.slice(split + 1) };
}

test("Talon's command client takes a word by its hat, hides the hats and is refused what it may not do", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-talon-door-");
  const temp = scratchDir("infinitary-talon-door-tmp-");
  seedCards(userDataDir);
  const folder = communicationDir({ TMPDIR: temp });
  const { app, page, close } = await launchApp({
    userDataDir,
    withMockProvider: true,
    hats: true,
    env: { TMPDIR: temp },
  });
  let sent = 0;
  /** Writes one request as Talon's client does, presses the key, and reads the answer it leaves. */
  async function ask(
    commandId: string,
    args: unknown[],
    output = false,
  ): Promise<Record<string, unknown>> {
    const uuid = `00000000-0000-4000-8000-${String(++sent).padStart(12, "0")}`;
    const response = join(folder, "response.json");
    rmSync(response, { force: true });
    writeFileSync(
      join(folder, "request.json"),
      JSON.stringify({ uuid, commandId, args, returnCommandOutput: output, waitForFinish: true }),
    );
    await pressWindowKey(app, "F17", ["meta", "shift"]);
    await expect
      .poll(() => existsSync(response) && readFileSync(response, "utf8").endsWith("\n"), {
        timeout: 20_000,
      })
      .toBe(true);
    const answer = JSON.parse(readFileSync(response, "utf8")) as Record<string, unknown>;
    expect(answer.uuid).toBe(uuid);
    return answer;
  }
  try {
    // Talon's client stops when the folder is missing, before it writes a request or presses the key,
    // so the app has made it with no press.
    await expect.poll(() => existsSync(folder), { timeout: 30_000 }).toBe(true);
    await promptInput(page).fill("alpha beta gamma");
    await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
    const beta = await hatOver(page, "beta");

    await test.step("take on a hat selects its word in the message box", async () => {
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "take beta",
          usePrePhraseSnapshot: false,
          action: {
            name: "setSelection",
            target: {
              type: "primitive",
              mark: { type: "decoratedSymbol", symbolColor: beta.style, character: beta.char },
            },
          },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect
        .poll(() =>
          promptInput(page).evaluate((field) => {
            const input = field as HTMLTextAreaElement;
            return input.value.slice(input.selectionStart, input.selectionEnd);
          }),
        )
        .toBe("beta");
    });

    await test.step("a command that opens a box leaves the cursor in it", async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "focus beta",
          usePrePhraseSnapshot: false,
          action: {
            name: "executeCommand",
            commandId: "focus.main-message",
            target: {
              type: "primitive",
              mark: { type: "decoratedSymbol", symbolColor: beta.style, character: beta.char },
            },
          },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect(promptInput(page)).toBeFocused();
    });

    await test.step("take line selects the whole message", async () => {
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "take line",
          usePrePhraseSnapshot: false,
          action: {
            name: "setSelection",
            target: {
              type: "primitive",
              modifiers: [{ type: "containingScope", scopeType: { type: "line" } }],
            },
          },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect
        .poll(() =>
          promptInput(page).evaluate((field) => {
            const input = field as HTMLTextAreaElement;
            return input.value.slice(input.selectionStart, input.selectionEnd);
          }),
        )
        .toBe("alpha beta gamma");
    });

    await test.step("chuck on a hat over text no message box holds is refused in words", async () => {
      const outside = await page.evaluate(() => {
        const own = ["alpha", "beta", "gamma"];
        const found = [
          ...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat-word]"),
        ].find((hat) => !own.includes(hat.dataset.hatWord ?? ""));
        return found?.dataset.hat ?? "";
      });
      expect(outside).not.toBe("");
      const split = outside.lastIndexOf("-");
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "chuck",
          usePrePhraseSnapshot: false,
          action: {
            name: "remove",
            target: {
              type: "primitive",
              mark: {
                type: "decoratedSymbol",
                symbolColor: outside.slice(0, split),
                character: outside.slice(split + 1),
              },
            },
          },
        },
      ]);
      expect(answer.error).toContain("read-only");
    });

    await test.step("a command the app does not answer is refused by its id", async () => {
      const answer = await ask("workbench.action.quickOpen", []);
      expect(answer.error).toBe("Infinitary does not answer workbench.action.quickOpen");
    });

    await test.step("follow on a hat over a button presses it, as a person's click does", async () => {
      // A button of the running window, added here so that pressing it has an effect nothing else shares.
      await page.evaluate(() => {
        const button = document.createElement("button");
        button.id = "talon-door-probe";
        button.textContent = "Archive";
        button.dataset.presses = "0";
        button.style.cssText = "position:fixed;top:80px;left:80px;z-index:50";
        button.addEventListener("click", () => {
          button.dataset.presses = String(Number(button.dataset.presses) + 1);
        });
        document.body.append(button);
      });
      const archive = await hatOver(page, "Archive");
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "follow archive",
          usePrePhraseSnapshot: false,
          action: {
            name: "followLink",
            target: {
              type: "primitive",
              mark: {
                type: "decoratedSymbol",
                symbolColor: archive.style,
                character: archive.char,
              },
            },
          },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect(page.locator("#talon-door-probe")).toHaveAttribute("data-presses", "1");
      await page.evaluate(() => document.querySelector("#talon-door-probe")?.remove());
    });

    await test.step("scout opens the card's find, and bring with the cursor there answers with a fallback", async () => {
      await showCard(page, "Ready to merge");
      // Wait for the card page's first read: a command names hats as they are after it.
      await hatOver(page, "Merge", cardBodyElement(page, "Ready to merge"));
      const scouted = await hatOver(
        page,
        "Merge",
        shownEntry(page).getByRole("button", { name: "Merge" }),
      );
      const opened = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "scout Merge",
          usePrePhraseSnapshot: false,
          action: {
            name: "findInDocument",
            target: {
              type: "primitive",
              mark: {
                type: "decoratedSymbol",
                symbolColor: scouted.style,
                character: scouted.char,
              },
            },
          },
        },
      ]);
      expect(opened.error).toBeNull();
      const find = page.locator("[data-card-find-field]");
      await expect(find).toBeVisible();
      await expect(find).toHaveValue("Merge");
      await focusOn(find);
      const before = await promptInput(page).inputValue();
      const brought = await hatOver(page, "beta");
      const answer = await ask(
        "cursorless.command",
        [
          {
            version: 7,
            spokenForm: "bring beta",
            usePrePhraseSnapshot: false,
            action: {
              name: "replaceWithTarget",
              source: {
                type: "primitive",
                mark: {
                  type: "decoratedSymbol",
                  symbolColor: brought.style,
                  character: brought.char,
                },
              },
              destination: { type: "implicit" },
            },
          },
        ],
        true,
      );
      expect(answer.error).toBeNull();
      expect(answer.returnValue).toEqual({
        fallback: { action: "insert", modifiers: [], text: "beta" },
      });
      await expect(find).toHaveValue("Merge");
      await expect(promptInput(page)).toHaveValue(before);
      await page.keyboard.press("Escape");
      await expect(find).toBeHidden();
    });

    for (const [title, label, id, bodyWord] of [
      ["Ready to ship", "Approve", "card-door-approve", "change"],
      ["Ready to merge", "Merge", "card-door-merge", "Merge"],
    ] as const) {
      await test.step(`follow on a hat over a card's ${label} button presses it`, async () => {
        await showCard(page, title);
        // Wait for the card page's first read: a command names hats as they are after it.
        await hatOver(page, bodyWord, cardBodyElement(page, title));
        const hat = await hatOver(
          page,
          label,
          shownEntry(page).getByRole("button", { name: label }),
        );
        const answer = await ask("cursorless.command", [
          {
            version: 7,
            spokenForm: `follow ${label}`,
            usePrePhraseSnapshot: false,
            action: {
              name: "followLink",
              target: {
                type: "primitive",
                mark: { type: "decoratedSymbol", symbolColor: hat.style, character: hat.char },
              },
            },
          },
        ]);
        expect(answer.error).toBeNull();
        // The card's saved choice is the button's own action run, as a click on it records.
        await expect
          .poll(() =>
            readSavedData(
              userDataDir,
              (db) =>
                db
                  .prepare<[string], { chosen_action: string | null }>(
                    "SELECT chosen_action FROM cards WHERE id = ?",
                  )
                  .get(id)?.chosen_action ?? null,
            ),
          )
          .toBe(label.toLowerCase());
      });
    }

    /** Talon's "link" on a hat: Cursorless's url scope around the hat's word. */
    const linkOn = (hat: { style: string; char: string }) => ({
      type: "primitive",
      mark: { type: "decoratedSymbol", symbolColor: hat.style, character: hat.char },
      modifiers: [{ type: "containingScope", scopeType: { type: "url" } }],
    });

    // FORK-863, the captain: "follow link air", where the link is the scope and air is the hat.
    await test.step("follow link on a word of a link or button presses it, and take link selects its whole name", async () => {
      await page.evaluate(() => {
        const panel = document.createElement("div");
        panel.id = "talon-door-links";
        panel.style.cssText =
          "position:fixed;top:80px;left:80px;z-index:50;width:480px;padding:8px;background:var(--bg-1)";
        panel.innerHTML =
          `<p>Open <a id="weekly" data-presses="0" href="#weekly">the <b>weekly</b> report</a> before the review.</p>` +
          `<p>The preview runs at <a id="preview" data-presses="0" href="http://staging:8300">staging:8300</a> today.</p>`;
        for (const link of panel.querySelectorAll<HTMLElement>("[data-presses]")) {
          link.addEventListener("click", (event) => {
            event.preventDefault();
            link.dataset.presses = String(Number(link.dataset.presses) + 1);
          });
        }
        document.body.append(panel);
      });
      for (const [word, id] of [
        ["weekly", "#weekly"],
        ["staging", "#preview"],
      ] as const) {
        const answer = await ask("cursorless.command", [
          {
            version: 7,
            spokenForm: `follow link ${word}`,
            usePrePhraseSnapshot: false,
            action: { name: "followLink", target: linkOn(await hatOver(page, word)) },
          },
        ]);
        expect(answer.error, word).toBeNull();
        await expect(page.locator(id)).toHaveAttribute("data-presses", "1");
      }
      const take = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "take link weekly",
          usePrePhraseSnapshot: false,
          action: { name: "setSelection", target: linkOn(await hatOver(page, "weekly")) },
        },
      ]);
      expect(take.error).toBeNull();
      expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
        "the weekly report",
      );
    });

    await test.step("take block on a word of a link selects the paragraph it sits in, across the link", async () => {
      const weekly = await hatOver(page, "weekly");
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "take block weekly",
          usePrePhraseSnapshot: false,
          action: {
            name: "setSelection",
            target: {
              type: "primitive",
              mark: { type: "decoratedSymbol", symbolColor: weekly.style, character: weekly.char },
              modifiers: [{ type: "containingScope", scopeType: { type: "paragraph" } }],
            },
          },
        },
      ]);
      expect(answer.error).toBeNull();
      expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
        "Open the weekly report before the review.",
      );
    });

    await test.step("take file with a page button focused selects the page's paragraphs, not only the first", async () => {
      await page.evaluate(() => {
        const button = document.createElement("button");
        button.id = "talon-door-focus";
        button.textContent = "Focus";
        document.querySelector("#talon-door-links")?.append(button);
        button.focus();
      });
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "take file",
          usePrePhraseSnapshot: false,
          action: {
            name: "setSelection",
            target: {
              type: "primitive",
              modifiers: [{ type: "containingScope", scopeType: { type: "document" } }],
            },
          },
        },
      ]);
      expect(answer.error).toBeNull();
      const selected = await page.evaluate(() => window.getSelection()?.toString() ?? "");
      expect(selected).toContain("the weekly report before the review.");
      expect(selected).toContain("staging:8300 today.");
      await page.evaluate(() => {
        window.getSelection()?.removeAllRanges();
        document.querySelector("#talon-door-links")?.remove();
      });
    });

    await test.step("follow link on a word of a card's two-word button presses it", async () => {
      await showCard(page, "Ready to publish");
      // Wait for the card page's first read: a command names hats as they are after it.
      await hatOver(page, "Send", cardBodyElement(page, "Ready to publish"));
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "follow link changelog",
          usePrePhraseSnapshot: false,
          action: {
            name: "followLink",
            target: linkOn(
              await hatOver(
                page,
                "changelog",
                shownEntry(page).getByRole("button", { name: "Publish changelog" }),
              ),
            ),
          },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect
        .poll(() =>
          readSavedData(
            userDataDir,
            (db) =>
              db
                .prepare<[string], { chosen_action: string | null }>(
                  "SELECT chosen_action FROM cards WHERE id = ?",
                )
                .get("card-door-link")?.chosen_action ?? null,
          ),
        )
        .toBe("publish");
    });

    /** Intent (the captain's answer on the review of FORK-57, "build Talon on card words"): Talon takes, scrolls to and chucks words inside a card's own page. */
    await test.step("take, crown and chuck on a hat over a card's words run through the card's page", async () => {
      await showCard(page, "Name the export");
      const onWord = async (word: string) => {
        const hat = await hatOver(page, word);
        return {
          type: "primitive",
          mark: { type: "decoratedSymbol", symbolColor: hat.style, character: hat.char },
        };
      };
      const body = cardBody(page, "Name the export");
      let answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "take release",
          usePrePhraseSnapshot: false,
          action: { name: "setSelection", target: await onWord("release") },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect
        .poll(() => body.locator("body").evaluate(() => String(getSelection())))
        .toBe("release");
      // Intent (FORK-1321's plan): the take is the card's own visual selection, so the preset's keys carry on from it.
      await expect(body.locator("[data-inf-visual-caret]")).toHaveCount(1);
      const caretLeft = () =>
        body
          .locator("[data-inf-visual-caret]")
          .evaluate((caret) => caret.getBoundingClientRect().left);
      const before = await caretLeft();
      await page.keyboard.press("Shift+ArrowRight");
      // Chromium extends a plain page selection by itself, so the drawn caret moving is what only visual mode does.
      await expect.poll(caretLeft).toBeGreaterThan(before);
      await expect
        .poll(() => body.locator("body").evaluate(() => String(getSelection())))
        .toBe("release ");
      answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "crown release",
          usePrePhraseSnapshot: false,
          action: { name: "scrollToTop", target: await onWord("release") },
        },
      ]);
      expect(answer.error).toBeNull();
      await focusOn(promptInput(page));
      answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "chuck this",
          usePrePhraseSnapshot: false,
          action: { name: "remove", target: await onWord("this") },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect(body.getByLabel("File name")).toHaveValue("remove word");
      // The cursor goes back to the message box the command was said from.
      await expect(promptInput(page)).toBeFocused();
      // "change" removes a word of the card's box and leaves the caret there, with no refusal.
      await clickInBody(body.getByLabel("File name"));
      answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "change remove",
          usePrePhraseSnapshot: false,
          action: { name: "clearAndSetSelection", target: await onWord("remove") },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect(body.getByLabel("File name")).toHaveValue(" word");
      await expect(body.getByLabel("File name")).toBeFocused();
      // "bring" to the cursor in a card's box is answered with the fallback, which Talon types there; the window writes nothing in the box.
      answer = await ask(
        "cursorless.command",
        [
          {
            version: 7,
            spokenForm: "bring release",
            usePrePhraseSnapshot: false,
            action: {
              name: "replaceWithTarget",
              source: await onWord("release"),
              destination: { type: "implicit" },
            },
          },
        ],
        true,
      );
      expect(answer.error).toBeNull();
      expect(answer.returnValue).toEqual({
        fallback: { action: "insert", modifiers: [], text: "release" },
      });
      await expect(body.getByLabel("File name")).toHaveValue(" word");
    });

    await test.step("a phrase names the hats drawn when it began, after words were typed and the overlay drew again", async () => {
      await focusOn(promptInput(page));
      await promptInput(page).fill("alpha beta gamma");
      const before = await hatOver(page, "beta");
      // Talon's client touches this file as a phrase begins; its time is the phrase's start.
      writeFileSync(join(folder, "signals", "prePhrase"), "");
      await promptInput(page).fill("now alpha beta gamma");
      await hatOver(page, "now");
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "take beta",
          usePrePhraseSnapshot: true,
          action: {
            name: "setSelection",
            target: {
              type: "primitive",
              mark: { type: "decoratedSymbol", symbolColor: before.style, character: before.char },
            },
          },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect
        .poll(() =>
          promptInput(page).evaluate((field) => {
            const input = field as HTMLTextAreaElement;
            return [
              input.value.slice(input.selectionStart, input.selectionEnd),
              input.selectionStart,
            ];
          }),
        )
        .toEqual(["beta", 10]);
    });

    await test.step("toggleDecorations false hides the hats and true shows them again", async () => {
      expect((await ask("cursorless.toggleDecorations", [false])).error).toBeNull();
      await expect.poll(() => hats(page).count()).toBe(0);
      expect((await ask("cursorless.toggleDecorations", [true])).error).toBeNull();
      await expect.poll(() => hats(page).count()).toBeGreaterThan(0);
    });

    await test.step("a command that opens the command search from the message keeps the cursor in that box", async () => {
      await focusOn(promptInput(page));
      // The step above hid and showed the hats, which chooses every hat afresh, so beta's hat may differ from the first one read.
      const searched = await hatOver(page, "beta");
      const answer = await ask("cursorless.command", [
        {
          version: 7,
          spokenForm: "search beta",
          usePrePhraseSnapshot: false,
          action: {
            name: "executeCommand",
            commandId: "commands.search",
            target: {
              type: "primitive",
              mark: {
                type: "decoratedSymbol",
                symbolColor: searched.style,
                character: searched.char,
              },
            },
          },
        },
      ]);
      expect(answer.error).toBeNull();
      await expect(promptInput(page)).not.toBeFocused();
      expect(
        await page.evaluate(() => {
          const active = document.activeElement;
          return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
        }),
      ).toBe(true);
      await page.keyboard.press("Escape");
      await focusOn(promptInput(page));
    });
  } finally {
    await close();
  }
});
