import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import * as m from "../../src/shared/i18n/messages.generated";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, shownEntry } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Intent: hats follow what each surface is for (docs/hats.md, "Where hats
 * are left out"). A card is read and annotated, so every word of it wears a
 * hat; Settings is for picking, so only what can be pressed or picked wears
 * one, the theme tiles included, and a row's title and description wear none.
 */

const CARD_TITLE = "Name the export file";

/** Each drawn hat's word and the element under the letter it sits over. */
function drawnHats(): { word: string; under: Element | null }[] {
  return [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")].map(
    (hat) => {
      const at = hat.getBoundingClientRect();
      return {
        word: hat.dataset.hatWord ?? "",
        under: document.elementFromPoint(at.left + at.width / 2, at.bottom + 4),
      };
    },
  );
}

/** The words of hats drawn over `region`. */
function hatWordsOver(region: Element | null): string[] {
  if (!region) return [];
  return drawnHats()
    .filter((hat) => hat.under !== null && region.contains(hat.under))
    .map((hat) => hat.word);
}

/** The innermost element of `row` whose whole text is `words`, as a row's title or description is. */
function textOf(row: Element, words: string): Element {
  const found = [...row.querySelectorAll("div, span, p")].filter((el) => el.textContent === words);
  const innermost = found.find((el) => !found.some((other) => other !== el && el.contains(other)));
  if (!innermost) throw new Error(`No element reads "${words}"`);
  return innermost;
}

const setting = (id: string) => document.querySelector(`[data-setting="${id}"]`) as Element;

test("a card wears a hat on every word, and Settings only on what can be pressed or picked", async () => {
  const home = subscribed(await seededHome({ title: CARD_TITLE }));
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await openSize();
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: CARD_TITLE, exact: true })).toBeVisible();

  // The card's title is plain text, not a control, and each of its words wears a hat.
  await expect
    .poll(() => hatWordsOver(shownEntry()).filter((word) => CARD_TITLE.split(" ").includes(word)))
    .toEqual(expect.arrayContaining(CARD_TITLE.split(" ")));

  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: m.panelSettingsAppearance(), exact: true }));

  // The card size pills are picked, so they wear hats; their row's title and description are static labels and wear none.
  const cardSize = setting("default-card-size");
  await expect.poll(() => hatWordsOver(cardSize)).toContain(m.settingsAppearanceCardWide());
  expect(hatWordsOver(textOf(cardSize, m.settingsAppearanceCardSize()))).toEqual([]);
  expect(hatWordsOver(textOf(cardSize, m.settingsAppearanceCardSizeDescription()))).toEqual([]);
  expect(hatWordsOver(document.querySelector('[data-settings-tab="appearance"]'))).toEqual([
    m.panelSettingsAppearance(),
  ]);
  // The top bar's Settings title is a static label too.
  const topBar = document.querySelector("[data-topbar-start]") as Element;
  expect(hatWordsOver(textOf(topBar, m.shellTopBarSettings()))).toEqual([]);

  // Each theme tile's name wears a hat; the row's own title and description wear none.
  const theme = setting("theme");
  theme.scrollIntoView({ block: "center" });
  const tile = (value: string) => document.querySelector(`[data-theme-tile="${value}"]`);
  await expect.poll(() => hatWordsOver(tile("dark"))).toEqual([m.settingsAppearanceThemeDark()]);
  await expect.poll(() => hatWordsOver(tile("light"))).toEqual([m.settingsAppearanceThemeLight()]);
  expect(hatWordsOver(textOf(theme, m.settingsAppearanceTheme()))).toEqual([]);
  expect(hatWordsOver(textOf(theme, m.settingsAppearanceThemeDescription()))).toEqual([]);
});
