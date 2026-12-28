import * as m from "@shared/i18n/messages.generated";
import type { InvokeResponse } from "@shared/ipc";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { inLanguage } from "../../src/shared/i18n/current";
import { LONG_PLACE, LONG_PLACE_TITLE, SIGN_IN_TITLE } from "../fixtures/fork_screenStepsLanguage";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * The approved screen-steps plan (FORK-1511): the head says "Screen step ·
 * <where>" in every catalog language, and a place at its 64-character limit
 * keeps the tag readable on a narrow card without reaching the corner buttons.
 */
const LANGUAGE = "de";
/** Pages to the card by its title with the pager's button in the window's language. */
async function showCard(title: string): Promise<void> {
  const region = page.getByRole("region", { name: title, exact: true });
  const next = inLanguage(LANGUAGE, () => m.uiCardStackNext());
  for (let step = 0; step < 3 && !region.query(); step += 1) {
    await userEvent.click(page.getByRole("button", { name: next, exact: true }));
    await stageAtRest();
  }
  await expect.element(region).toBeVisible();
  await stageAtRest();
}
const head = () => document.querySelector<HTMLElement>("[data-card-screen-step]");

test("the tag reads in German with the task browser worded in German, and a long place stays inside a narrow head", async () => {
  const seeded = subscribed(await seededHome());
  const prefs = seeded["inf:shell:preferences"] as InvokeResponse<"inf:shell:preferences">;
  const home = {
    ...seeded,
    "inf:shell:preferences": { ...prefs, appearance: { ...prefs.appearance, language: LANGUAGE } },
  };
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await page.viewport(560, 800);
  await openWindow(bridge);

  await showCard(SIGN_IN_TITLE);
  const german = inLanguage(LANGUAGE, () =>
    m.cardScreenStep({ where: m.cardScreenStepWhereBrowser() }),
  );
  expect(german).not.toBe(
    inLanguage("en", () => m.cardScreenStep({ where: m.cardScreenStepWhereBrowser() })),
  );
  await expect.poll(() => head()?.textContent).toContain(german);

  await showCard(LONG_PLACE_TITLE);
  await expect
    .poll(() => head()?.textContent)
    .toContain(inLanguage(LANGUAGE, () => m.cardScreenStep({ where: LONG_PLACE })).slice(0, 14));
  const tag = head()?.getBoundingClientRect();
  const corner = document
    .querySelector('[data-card-layer] [data-stage-entry="shown"] [data-card-corner]')
    ?.getBoundingClientRect();
  expect(tag?.width).toBeGreaterThan(40);
  expect(corner).toBeDefined();
  // The tag ends before the corner buttons begin, whatever the place's length.
  expect(tag?.right ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(corner?.left ?? 0);
});
