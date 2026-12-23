import type { CardAction } from "@shared/cards";
import { expect, test } from "vitest";
import { PENDING_LABEL } from "../../src/renderer/src/design/core/Button";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { hatWordsOver } from "./hatWords";
import { bodyDrawn, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: the captain's ask to take the hats off a card's numbered choices,
 * which "are already captured by existing commands", keeping them on a fifth
 * or later choice, which no command reaches, and off the word Working: "we
 * don't need a hat over the word working" (docs/hats.md, "Where hats are
 * left out"). Each of ⌘1 to ⌘4 still presses its own choice once the hats
 * are gone. The first mate's own Working line is
 * tests/browser/hats-working-bare.test.tsx's. Fixture: a first mate decision
 * card with five choices and a quiet Explain more, the fifth choice pressed
 * while the core holds the answer, and a live call's chip over the maximized
 * card. Failure: a hat over a choice that has a key, over a pressed button's
 * Working… or over the chip's Working, a fifth choice, Chat or the title
 * without hats, or a choice key pressing another choice.
 */

const CARD_ID = "card-hats-bare-words";
const TITLE = "Pick the export file's name";
const BODY = "<p>The nightly export writes one file. Which name should it take?</p>";
const ACTIONS: CardAction[] = [
  { id: "explain", label: "Explain more", variant: "ghost" },
  { id: "keep", label: "Keep the old name" },
  { id: "ask", label: "Ask me each time" },
  { id: "project", label: "Use the project name" },
  { id: "later", label: "Not now", declines: true },
  { id: "date", label: "Use the date", default: true },
];
const HELD = "Not this time.";

const footer = (id: string) =>
  document.querySelector(`${SHOWN_ENTRY} [data-card-action-id="${id}"]`) as HTMLButtonElement;

test("a card's first four choices wear no hat and their keys still press them, while a fifth choice, Chat and the title keep theirs", async () => {
  const home = subscribed(
    await seededHome({ cardId: CARD_ID, title: TITLE, body: BODY, actions: ACTIONS }),
  );
  const bridge = fakeBridge(home);
  bridge.answer("inf:cards:seen-update", { ok: true });
  // The core refuses each press, so the card comes back for the next key.
  bridge.answer("inf:cards:act", { refusal: HELD });
  await openSize();
  await openWindow(bridge);
  await bodyDrawn(TITLE);
  await stageAtRest();

  // The fifth choice has no key, so it keeps a hat on each of its words.
  await expect
    .poll(() => hatWordsOver(footer("keep")))
    .toEqual(expect.arrayContaining(["Keep", "the", "old", "name"]));
  // Chat, the quiet Explain more and the card's title keep theirs too.
  expect(hatWordsOver(document.querySelector(`${SHOWN_ENTRY} [data-card-chat]`))).toContain("Chat");
  expect(hatWordsOver(footer("explain"))).toEqual(expect.arrayContaining(["Explain", "more"]));
  expect(hatWordsOver(document.querySelector(`${SHOWN_ENTRY} [data-card-title]`))).toEqual(
    expect.arrayContaining(["Pick", "export", "name"]),
  );
  // The four choices that ⌘1 to ⌘4 press wear none, on their labels or their keys.
  for (const id of ["date", "later", "project", "ask"])
    expect(hatWordsOver(footer(id)), `hats over ${id}`).toEqual([]);

  // Section: each choice key presses its own choice: the default first, then right to left.
  const pressedBy = async (key: 1 | 2 | 3 | 4): Promise<unknown> => {
    bridge.push("inf:keyboard:command", { command: `cards.choice-${key}` });
    await expect.poll(() => bridge.requests("inf:cards:act").length).toBe(key);
    await expect.poll(() => footer("date")?.disabled).toBe(false);
    await bodyDrawn(TITLE);
    await stageAtRest();
    return bridge.requests("inf:cards:act")[key - 1]?.[1];
  };
  expect(await pressedBy(1)).toBe("date");
  expect(await pressedBy(2)).toBe("later");
  expect(await pressedBy(3)).toBe("project");
  expect(await pressedBy(4)).toBe("ask");

  // Section: the fifth choice, pressed and held in flight, reads Working… with no hat on it.
  // Appearance's switch turned off keeps a pressed choice on its card until its answer.
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.setState({ choiceLeavesAtOnce: false });
  let release = () => {};
  bridge.answer(
    "inf:cards:act",
    () =>
      new Promise((resolve) => {
        release = () => resolve({ refusal: HELD });
      }),
  );
  const before = hatWordsOver(footer("keep"));
  footer("keep").click();
  const pendingHats = () => {
    const button = footer("keep");
    if (button?.innerText !== PENDING_LABEL) return `not pending: ${button?.innerText}`;
    return hatWordsOver(button);
  };
  // The overlay swaps its hats in one step, so the label's hats are gone only once it read the pending label.
  await expect.poll(pendingHats).not.toEqual(before);
  expect(pendingHats()).toEqual([]);
  release();
  await expect.poll(() => footer("keep")?.disabled).toBe(false);
  useShellStore.setState({ choiceLeavesAtOnce: true });
  await bodyDrawn(TITLE);
  await stageAtRest();

  // Section: over the maximized card, a live call's chip says Working with no hat on it.
  const { useCallStore } = await import("../../src/renderer/src/call/callController");
  useCallStore.setState({ state: "live", liveAt: Date.now(), working: 1 });
  bridge.push("inf:keyboard:command", { command: "cards.maximize" });
  const chipWords = () => document.querySelector('[data-call-chip="working"] .call-words');
  await expect.poll(() => chipWords()?.textContent).toBe(m.shellLastTurnWorking());
  await stageAtRest();
  await expect
    .poll(() => hatWordsOver(document.querySelector(`${SHOWN_ENTRY} [data-card-title]`)))
    .toEqual(expect.arrayContaining(["Pick", "export", "name"]));
  expect(hatWordsOver(chipWords())).toEqual([]);
  useCallStore.setState({ state: "idle", liveAt: null, working: 0 });
});
