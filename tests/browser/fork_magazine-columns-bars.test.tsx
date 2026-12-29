import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MAXIMIZE_LABEL } from "../../src/renderer/src/design/cards/cardSizeWords";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { bodyDrawn, inCardBody, showCard, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * Intent (FORK-1519's approved plan, part 1): "Change bars sit beside their part in whichever
 * column it lands in." A revised card maximized in two columns draws each new part's bar in the
 * gap, to the left of the part, also when the part lands in the right column.
 */

const READING = "Compare the two release plans";
const PARAGRAPH =
  "I recommend the second plan: it keeps billing and login in one release, so people sign in once and see one set of changes, and the support team answers one question instead of two.";
const prose = (count: number, tag: string) =>
  Array.from({ length: count }, (_, at) => `<p data-${tag}="${at}">${PARAGRAPH} (${at})</p>`).join(
    "",
  );

async function maximize(): Promise<void> {
  const button = page
    .getByRole("button", { name: MAXIMIZE_LABEL, exact: true })
    .query() as HTMLElement;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await stageAtRest();
  await expect
    .poll(() => document.querySelector("[data-card-layer][data-card-maximized]") !== null)
    .toBe(true);
}

test("a change bar stands in the gap beside its part in the right column", async () => {
  const OLD = prose(6, "a");
  const bridge = fakeBridge(
    await seededHome({
      cards: [
        {
          title: READING,
          body: OLD,
          revised:
            OLD +
            Array.from(
              { length: 6 },
              (_, at) => `<p data-new="${at}">${PARAGRAPH} (new ${at})</p>`,
            ).join(""),
        },
      ],
    }),
  );
  await page.viewport(1_382, 900);
  await openWindow(bridge);
  await showCard(READING);
  await bodyDrawn(READING);
  await maximize();
  await expect
    .poll(async () =>
      inCardBody(READING, () => document.documentElement.getAttribute("data-inf-columns")),
    )
    .toBe("");
  const bars = await inCardBody(READING, () => {
    const parts = [...document.querySelectorAll("p[data-new]")].map((part) =>
      part.getBoundingClientRect(),
    );
    const first = (document.querySelector("p[data-a]") as Element).getBoundingClientRect();
    return {
      leftColumnRight: first.right,
      bars: [...document.querySelectorAll("[data-inf-bar]")].map((bar) => {
        const rect = bar.getBoundingClientRect();
        const part = parts.find((each) => Math.abs(each.top - rect.top) < 2);
        return { right: rect.right, partLeft: part?.left ?? null };
      }),
    };
  });
  expect(bars.bars.length, JSON.stringify(bars)).toBeGreaterThan(0);
  const inRight = bars.bars.filter((bar) => (bar.partLeft ?? 0) > bars.leftColumnRight);
  expect(inRight.length, JSON.stringify(bars)).toBeGreaterThan(0);
  for (const bar of inRight) {
    // The bar ends before its part and starts after the left column.
    expect(bar.right).toBeLessThanOrEqual(bar.partLeft as number);
    expect(bar.right).toBeGreaterThan(bars.leftColumnRight);
  }
});
