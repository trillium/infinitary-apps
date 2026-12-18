import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * A window controlling a home built without the card export setting: the home refuses the read
 * (docs/card-export.md, "The setting"), so Settings → General leaves the row out.
 */

const row = () => document.querySelector<HTMLElement>('[data-setting="card-export"]');

test("leaves the row out when the home refuses to read the setting", async () => {
  const home = freshHome();
  const bridge = fakeBridge(home);
  bridge.answer("inf:settings:card-export:get", () => {
    throw new Error("Error invoking remote method 'inf:settings:card-export:get': no handler");
  });
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await expect.element(page.getByText("Crew actions").first()).toBeInTheDocument();
  await expect
    .poll(() => bridge.requests("inf:settings:card-export:get").length)
    .toBeGreaterThan(0);
  await expect.poll(() => row()).toBeNull();
});
