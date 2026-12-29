import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { buttons, inRow, openMenu, openPhone, openRow, readsWhole, shown } from "./phoneProjectRow";
import { all, atRest, one, phase, press } from "./projectRow";

// A web view page on a phone, 402 px wide: the open project row ran under the
// top bar's buttons, so a tap on its +N pill opened the update notice and its
// closing arrow could not be pressed. Every pill of the row, its +N pill and
// its closing arrow can be read and tapped whole beside the buttons the bar
// holds, whichever project is focused.

test("on a phone's page every control of the open project row can be tapped beside the bar's buttons", async () => {
  const phone = await openPhone();

  // Section: with no update waiting, the focused project keeps its pill
  // without its counts, and the rest go behind the +N pill.
  await openRow();
  await openMenu("with no update waiting");
  await press('[data-project-focus-menu] [data-project-focus-option="WEB"]');
  await expect.poll(phase).toBe("closed");
  await openRow();
  readsWhole("focused on a short name");
  expect(inRow()).toEqual(["WEB"]);
  expect(one('[data-project-focus-option="WEB"]').getAttribute("aria-checked")).toBe("true");
  expect(buttons().filter(shown)).toHaveLength(buttons().length);
  await press('[data-project-focus-option="all"]');
  await expect.poll(phase).toBe("closed");

  const held = await phone.offerUpdate();

  // Section: beside the update, music and Settings buttons, and the +N pill opens its menu.
  await openRow();
  readsWhole("with an update waiting");
  expect(buttons().filter(shown)).toHaveLength(held);
  await openMenu("with an update waiting");

  // Section: focused on a project the row has no room for, the +N pill wears
  // the focus, and a key that opens the row lands on it.
  await press('[data-project-focus-menu] [data-project-focus-option="POR"]');
  await expect.poll(phase).toBe("closed");
  one("[data-project-focus-pill]").focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(phase).toBe("open");
  await atRest();
  readsWhole("focused on the longest name");
  expect(buttons().filter(shown)).toHaveLength(held);
  expect(inRow()).not.toContain("POR");
  expect(all("[data-project-focus-more][data-pf-focused]")).toHaveLength(1);
  expect(document.activeElement).toBe(one("[data-project-focus-more]"));
  await openMenu("focused on the longest name");
  expect((document.activeElement as HTMLElement).dataset.projectFocusOption).toBe("POR");
  await userEvent.keyboard("{Escape}");
  await press('[data-project-focus-option="all"]');
  await expect.poll(phase).toBe("closed");

  expect([...new Set(phone.bridge.unanswered)]).toEqual([]);
});
