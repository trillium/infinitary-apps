import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { MIC_TITLE } from "../fixtures/screenSteps";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { openSize, openWindow } from "./window";

const OUT = "/Users/m2mini0/Library/Application Support/infinitary/work/tasks/97ac3ad5/evidence";
const title = () =>
  document
    .querySelector(
      '[data-card-layer] [data-stage-entry="shown"]:not([aria-hidden]) [role="region"]',
    )
    ?.getAttribute("aria-label");

test("pictures", async () => {
  const bridge = fakeBridge(await seededHome());
  bridge.answer("inf:keyboard:run-answer", { ok: true });
  await openSize();
  await openWindow(bridge);
  await expect.poll(title).not.toBeNull();
  bridge.push("inf:keyboard:run-asked", {
    id: "q",
    ask: { kind: "run", command: "cards.screen-steps" },
  });
  await expect.poll(title).toBe(MIC_TITLE);
  await new Promise((r) => setTimeout(r, 1500));
  for (const theme of ["dark", "light"] as const) {
    document.body.dataset.theme = theme;
    await new Promise((r) => setTimeout(r, 600));
    await page.screenshot({ path: `${OUT}/screen-steps-after-${theme}.png` });
  }
});
