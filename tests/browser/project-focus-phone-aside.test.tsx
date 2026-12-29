import { expect, test } from "vitest";
import { commands } from "vitest/browser";
import {
  buttons,
  CONTROLS,
  foldRow,
  openPhone,
  openRow,
  openRowByArrow,
  readsWhole,
  shown,
} from "./phoneProjectRow";
import { all, one, phase } from "./projectRow";

// Where a phone's top bar holds too much for any of the open project row to
// fit beside it, what it holds steps aside while the row is open and comes
// back as it folds, so every control of the row can be tapped whole.

/**
 * Resolves as the row opens, before the page draws a frame. Reduced motion
 * makes opening a cut (the design skill's ProjectFocus page), so every pill is
 * in its place by then: a pill still waiting for its glide lies unseen over
 * All projects and takes its taps.
 */
function opensRow(): Promise<void> {
  return new Promise((resolve) => {
    new MutationObserver((_, watch) => {
      if (phase() !== "open") return;
      watch.disconnect();
      resolve();
    }).observe(one("[data-project-focus]"), { attributeFilter: ["data-project-focus"] });
  });
}

test("on a phone's page the bar's buttons step aside where the open project row has no room beside them", async () => {
  const phone = await openPhone();
  const held = await phone.offerUpdate();

  // Section: on a page whose computer controls another, the line that says so
  // takes the bar's start, and steps aside with the buttons.
  phone.bridge.push("inf:devices:this-mac", CONTROLS);
  await expect.poll(() => all("[data-remote-control]")).toHaveLength(1);
  await openRowByArrow();
  readsWhole("while its computer controls another");
  expect([one("[data-remote-control]"), ...buttons()].filter(shown)).toEqual([]);
  await foldRow();
  expect([one("[data-remote-control]"), ...buttons()].filter(shown)).toHaveLength(held + 1);
  phone.bridge.push("inf:devices:this-mac", { role: "home", left: null });
  await expect.poll(() => all("[data-remote-control]")).toHaveLength(0);

  // Section: Wrapped's labelled button leaves no room for the row beside it,
  // so the bar's buttons step aside while the row is open and come back.
  await phone.offerWrapped();
  await openRowByArrow();
  readsWhole("beside Wrapped's label");
  expect(buttons().filter(shown)).toEqual([]);
  await foldRow();
  expect(buttons().filter(shown)).toHaveLength(held + 1);

  // Section: once Wrapped was opened its button is an icon, and all of them stay.
  await phone.openedWrapped();
  await openRow();
  readsWhole("beside Wrapped's icon");
  expect(buttons().filter(shown)).toHaveLength(held + 1);
  await foldRow();

  // Section: Reduce motion's badge takes the rest of a phone's bar, so the buttons step aside.
  await commands.emulateReducedMotion("reduce");
  await expect.poll(() => buttons().length).toBe(held + 2);
  const open = opensRow();
  one("[data-project-focus-pill]").click();
  await open;
  readsWhole("beside the reduced motion badge, the moment it opens");
  expect(buttons().filter(shown)).toEqual([]);

  expect([...new Set(phone.bridge.unanswered)]).toEqual([]);
});
