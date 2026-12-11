import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { SHOWN_ENTRY, stageAtRest } from "./stack";
import { openWindow } from "./window";

// Source: the captain's ask that phones be fine in the web view (FORK-30, part fit-phone-width): a
// Mobile Safari check at 402 px showed the conversation's Cards pill wrapped under Everything.
test("at a phone's width the conversation's filter keeps both pills on one line inside the card", async () => {
  await page.viewport(402, 874);
  await openWindow(fakeBridge(subscribed(freshHome())));
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.getState().openConversation();
  await expect
    .poll(() => document.querySelector(`${SHOWN_ENTRY} [data-conversation]`))
    .not.toBeNull();
  await stageAtRest();

  const shown = (selector: string) => {
    const found = document.querySelector<HTMLElement>(`${SHOWN_ENTRY} ${selector}`);
    if (!found) throw new Error(`The conversation draws no ${selector}`);
    return found.getBoundingClientRect();
  };
  for (const view of ["Everything", "Cards"]) {
    if (view === "Cards") {
      await userEvent.click(page.getByRole("radio", { name: "Cards", exact: true }));
      await expect
        .poll(() =>
          document
            .querySelector(`${SHOWN_ENTRY} [data-conversation]`)
            ?.getAttribute("data-conversation"),
        )
        .toBe("cards");
    }
    const head = shown("[data-card-head]");
    const track = shown('[role="radiogroup"]');
    const pills = [
      ...document.querySelectorAll<HTMLElement>(`${SHOWN_ENTRY} [data-grouped-pill]`),
    ].map((pill) => pill.getBoundingClientRect());
    expect(pills, view).toHaveLength(2);
    const [everything, cards] = pills as [DOMRect, DOMRect];
    expect(cards.top, `${view}: Cards sits on Everything's line`).toBe(everything.top);
    expect(cards.left, `${view}: Cards follows Everything`).toBeGreaterThan(everything.right);
    expect(cards.right, `${view}: the pills stay inside the track`).toBeLessThanOrEqual(
      track.right,
    );
    expect(track.right, `${view}: the track stays inside the card's head`).toBeLessThanOrEqual(
      head.right,
    );
  }
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(402);
});
