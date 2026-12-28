import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  buttons,
  foldRow,
  inRow,
  openMenu,
  openPhone,
  openRow,
  PROJECTS,
  readsWhole,
  shown,
} from "./phoneProjectRow";
import { all, nameOf } from "./projectRow";
import { APP_WINDOW } from "./window";

// The open project row keeps clear of the bar's buttons in a right-to-left
// language too, where they are at the left, and the app's own window shows
// the whole row in either direction.

test("the open project row can be tapped whole in a right-to-left language, on a phone's page and in the app's window", async () => {
  const phone = await openPhone();
  const held = await phone.offerUpdate();
  await phone.offerWrapped();
  await phone.openedWrapped();

  // Section: right to left, the buttons are at the left and the row keeps clear of them there.
  await phone.readIn("ar");
  await openRow();
  readsWhole("in Arabic");
  expect(buttons().filter(shown)).toHaveLength(held + 1);
  await openMenu("in Arabic");
  await userEvent.keyboard("{Escape}");
  await foldRow();

  // Section: the app's own window has room for every project and every count, in either direction.
  await page.viewport(APP_WINDOW.width, APP_WINDOW.height);
  for (const language of ["ar", "en"] as const) {
    const way = await phone.readIn(language);
    await openRow();
    readsWhole(`in a window, ${way}`);
    expect(inRow()).toEqual(PROJECTS.map((project) => project.key));
    expect(all("[data-project-focus-more]")).toHaveLength(0);
    for (const pill of all('[data-project-focus-row] [role="radio"]')) {
      const counts = [...pill.querySelectorAll<HTMLElement>("[data-pf-count]")];
      expect(
        counts.map((count) => count.offsetWidth > 0),
        `${nameOf(pill)} shows its counts`,
      ).toEqual([true, true]);
    }
    await foldRow();
  }

  expect([...new Set(phone.bridge.unanswered)]).toEqual([]);
});
