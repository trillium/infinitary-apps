import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * Settings → General's card export switch (docs/card-export.md, "The setting"), under the
 * captain's fork direction that a feature ships on and can be switched off: the row shows the
 * home's own value, turning it off sends one change and shows off, and a home built without the
 * setting, which refuses the read, leaves the row out.
 */

const row = () => document.querySelector<HTMLElement>('[data-setting="card-export"]');
const switchOf = () => row()?.querySelector<HTMLButtonElement>('[role="switch"]') ?? null;

async function openGeneral() {
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
}

test("shows the home's value, turns it off from the row, and keeps the home's off on reopening", async () => {
  const home = freshHome();
  const bridge = fakeBridge(home);
  let on = true;
  bridge.answer("inf:settings:card-export:get", () => on);
  bridge.answer("inf:settings:card-export:set", (enabled) => {
    on = enabled;
    return on;
  });
  await openSize();
  await openWindow(bridge);
  await openGeneral();
  await expect.poll(() => switchOf()?.getAttribute("aria-checked")).toBe("true");
  expect(switchOf()?.disabled).toBe(false);
  await userEvent.click(switchOf() as HTMLElement);
  await expect.poll(() => switchOf()?.getAttribute("aria-checked")).toBe("false");
  expect(bridge.requests("inf:settings:card-export:set")).toEqual([[false]]);
  await userEvent.keyboard("{Escape}");
  await openGeneral();
  await expect.poll(() => switchOf()?.getAttribute("aria-checked")).toBe("false");
});
