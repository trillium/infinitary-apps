import { CARD_OVERLAY_ATTRIBUTE } from "@shared/cardOverlay";
import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { answerStack, bodyDrawn, SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * The ask: an anon mode that hides account names and email addresses in the
 * panels and the window, so a screenshot can be shared (docs/fork_anon-mode.md,
 * "The window"). The card overlay floats over other apps, so a screenshot of
 * the screen shows its card too. A home in anon mode keeps a Codex account
 * named by its address; the overlay draws a card naming it, in its title, its
 * body's frame and its thread, as Account 1, and nowhere as written.
 */

const ADDRESS = "kfarrow@example.org";
const HANDLE = "kfarrow";
/** What anon mode draws the home's one account as: the first place, as panels name an account. */
const PLACE = m.accountsPanelPlace({ number: "1" });
const title = (who: string) => `${who} is near its weekly limit`;
const line = (who: string) => `Move the crew's work off ${who} before it runs out.`;
const handover = (who: string) => `${who} takes over tonight.`;
/** The panel's width (`OVERLAY_WIDTH`, src/shared/cardOverlay.ts) and a laptop display's work area. */
const PANEL = { width: 592, height: 945 };

const shownText = () => document.querySelector<HTMLElement>(SHOWN_ENTRY)?.innerText ?? "";

/** What the card body's frame shows: its sandboxed page, read by the browser, as the window cannot. */
const bodyText = (frame: HTMLIFrameElement) =>
  commands.evaluateInFrame(frame.name, "() => document.body.innerText") as Promise<string>;

test("the card overlay draws a card's account as Account 1 in its title, body and thread", async () => {
  const home = await seededHome({
    account: { id: "acct_cx1", label: ADDRESS },
    card: {
      title: title(ADDRESS),
      body: `<p id="line">${line(ADDRESS)}</p>`,
      message: handover(HANDLE),
    },
  });
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:overlay:start", { cardId: null });
  bridge.answer("inf:overlay:ready", { ok: true });
  bridge.answer("inf:overlay:pointer", { ok: true });
  bridge.answer("inf:overlay:wide", { ok: true });
  bridge.answer("inf:overlay:hide", { ok: true });
  document.documentElement.setAttribute(CARD_OVERLAY_ATTRIBUTE, "");
  await page.viewport(PANEL.width, PANEL.height);
  await openWindow(bridge);

  await expect.element(page.getByRole("region", { name: title(PLACE), exact: true })).toBeVisible();
  await stageAtRest();
  // The overlay's frames are found by name: the browser's lookup by title does not reach them.
  const body = await bodyDrawn(title(PLACE));
  await expect.poll(() => bodyText(body)).toBe(line(PLACE));

  // The narrow panel shows the card's thread in its body's place.
  await userEvent.click(page.getByRole("button", { name: "thread · 1", exact: true }));
  await expect.poll(shownText).toContain(handover(PLACE));
  expect(document.body.innerText).not.toContain(HANDLE);
});
