import {
  ANTIGRAVITY_PROVIDER_ID,
  antigravityChipInstallNote,
  antigravityInstallLink,
  antigravityMissingText,
} from "@shared/antigravity";
import * as m from "@shared/i18n/messages.generated";
import {
  OPENCODE_FREE_PROVIDER_ID,
  opencodeInstallLink,
  opencodeMissingText,
} from "@shared/opencode";
import { UI_SIZES } from "@shared/preferences";
import type { ProviderUnavailable, ProviderView } from "@shared/providers";
import { SMALLEST_WINDOW } from "@shared/smallestWindow";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { chooseAtWelcome, shown } from "./devicesTab";
import { freshHome } from "./freshHome";
import { intersects, type Rect, within } from "./layout";
import { openSize, openWindow } from "./window";

/**
 * Intent: the ask that the welcome screen's crew-only row show Antigravity
 * and OpenCode free models, each with its install link, whole and unclipped
 * at every window width from the smallest window up. With neither program
 * installed, "crew only" and each install link stay on one line, each link
 * follows its own chip on the same line, and the chip row stays inside the
 * welcome band. Held to one line, the group made the row wider than the
 * band, which cut the row at both edges. On a narrower page, a larger Size's
 * or a phone's, a link the line cannot hold beside its chip takes the next
 * line alone, right under it. Settings, Intelligence's Add account row draws
 * the same group, where each link also stays beside its chip.
 */

const WIDEST_WINDOW = 1920;
const STEP = 32;
/** Settings' row is narrower than the band, so a link can part from its chip at more widths. */
const SETTINGS_STEP = 16;

/** What each crew provider's chip says on a computer without its program, in the core's own words. */
const MISSING: Record<string, ProviderUnavailable> = {
  [ANTIGRAVITY_PROVIDER_ID]: {
    note: antigravityChipInstallNote(),
    detail: antigravityMissingText(),
    link: antigravityInstallLink(),
  },
  [OPENCODE_FREE_PROVIDER_ID]: {
    note: m.accountsOpenCodeInstallFirst(),
    detail: opencodeMissingText(),
    link: opencodeInstallLink(),
  },
};

const box = (element: Element): Rect => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

/** How many lines an element's words take, read from its text's own boxes. */
function lines(element: Element): number {
  const middles: number[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects())
      if (rect.width > 0) middles.push(rect.top + rect.height / 2);
  }
  // Words on one line differ in face (the chip's mono note), never by half a line.
  const halfLine = Number.parseFloat(getComputedStyle(element).fontSize) / 2;
  middles.sort((a, b) => a - b);
  return middles.filter((middle, at) => at === 0 || middle - (middles[at - 1] ?? 0) > halfLine)
    .length;
}

const middleOf = (rect: Rect) => rect.y + rect.height / 2;
const onLineOf = (rect: Rect, line: Rect) =>
  middleOf(rect) > line.y && middleOf(rect) < line.y + line.height;

/**
 * Every way the crew-only row breaks the ask at the page's current width;
 * empty when it holds. With `linkMayDrop`, a link the band cannot hold beside
 * its chip may take the next line alone, right under it.
 */
function faults(linkMayDrop = false): string[] {
  const at = `${innerWidth}px`;
  const gate = document.querySelector('[data-first-run-gate="open"]');
  const row = gate?.querySelector('[data-connect-chips="stage"]');
  const group = row?.querySelector('[data-connect-group="crew"]');
  if (!gate || !row || !group) return [`${at}: no crew-only row`];
  const band = box(gate);
  // Across only: the band scrolls what does not fit down its height.
  const across = (inner: Rect) =>
    within({ ...inner, y: band.y, height: band.height }, band).map(
      (edge) => `past the band's ${edge}`,
    );
  const found = across(box(row)).map((fault) => `${at}: the chip row reaches ${fault}`);
  const label = group.querySelector(".fm-connect-label");
  if (!label) return [...found, `${at}: no crew only label`];
  const parts: [string, Element][] = [[label.textContent ?? "", label]];
  const pairs: [Element, Element][] = [];
  if (lines(label) !== 1) found.push(`${at}: "${label.textContent}" takes ${lines(label)} lines`);
  for (const id of Object.keys(MISSING)) {
    const chip = group.querySelector(`[data-connect-provider="${id}"]`);
    const link = group.querySelector(`[data-connect-install="${id}"]`);
    if (!chip || !link) {
      found.push(`${at}: ${id} has no chip or no install link in the group`);
      continue;
    }
    parts.push([chip.textContent ?? id, chip], [link.textContent ?? id, link]);
    for (const part of [chip, link])
      if (lines(part) !== 1) found.push(`${at}: "${part.textContent}" takes ${lines(part)} lines`);
    pairs.push([chip, link]);
  }
  for (const [chip, link] of pairs) {
    const chipBox = box(chip);
    const linkBox = box(link);
    const beside = onLineOf(linkBox, chipBox) && linkBox.x >= chipBox.x + chipBox.width;
    const others = parts.map(([, part]) => part).filter((part) => part !== link && part !== chip);
    const under =
      linkMayDrop &&
      linkBox.y >= chipBox.y + chipBox.height &&
      !others.some((part) => {
        const middle = middleOf(box(part));
        return (
          onLineOf(box(part), linkBox) || (middle > middleOf(chipBox) && middle < middleOf(linkBox))
        );
      });
    if (!beside && !under)
      found.push(
        `${at}: "${link.textContent}" is not ${linkMayDrop ? "beside its chip or alone right under it" : "beside its chip"}`,
      );
  }
  for (const [name, part] of parts)
    for (const fault of across(box(part))) found.push(`${at}: "${name}" reaches ${fault}`);
  for (const [first, a] of parts)
    for (const [second, b] of parts)
      if (a !== b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
        if (intersects(box(a), box(b))) found.push(`${at}: "${first}" overlaps "${second}"`);
  return found;
}

/**
 * The crew-only parts the band does not show whole once it scrolls to each:
 * the band scrolls what does not fit down its height.
 */
function cutOnceScrolled(): string[] {
  const at = `${innerWidth}x${innerHeight}`;
  const gate = document.querySelector<HTMLElement>('[data-first-run-gate="open"]');
  const group = gate?.querySelector('[data-connect-group="crew"]');
  if (!gate || !group) return [`${at}: no crew-only row`];
  return [
    ...group.querySelectorAll(".fm-connect-label, .fm-connect-chip, .fm-connect-chip-link"),
  ].flatMap((part) => {
    part.scrollIntoView({ block: "nearest" });
    return within(box(part), box(gate)).map(
      (edge) =>
        `${at}: "${part.textContent}" past the band's ${edge} (scrolled ${gate.scrollTop} of ${gate.scrollHeight - gate.clientHeight})`,
    );
  });
}

/** The install links in Settings' Add account row that do not sit beside their own chip. */
function apartInSettings(): string[] {
  const at = `${innerWidth}px`;
  const row = document.querySelector('[data-connect-chips="foot"]');
  if (!row) return [`${at}: no Add account row`];
  return Object.keys(MISSING).flatMap((id) => {
    const chip = row.querySelector(`[data-connect-provider="${id}"]`);
    const link = row.querySelector(`[data-connect-install="${id}"]`);
    if (!chip || !link) return [`${at}: ${id} has no chip or no install link`];
    const chipBox = box(chip);
    const linkBox = box(link);
    return onLineOf(linkBox, chipBox) && linkBox.x >= chipBox.x + chipBox.width
      ? []
      : [`${at}: "${link.textContent}" is not beside its chip`];
  });
}

test("the crew-only row keeps each install link whole beside its chip at every window width, at first launch and in Settings", async () => {
  const home = freshHome();
  const read = home["inf:auth:providers"];
  if (!Array.isArray(read)) throw new Error("The home answers no providers");
  // The home's own provider list, on a computer with neither crew program.
  const providers: ProviderView[] = read.map((provider) => {
    const missing = MISSING[provider.id];
    return missing ? { ...provider, authTypes: [], unavailable: missing } : provider;
  });
  expect(
    providers.filter((provider) => MISSING[provider.id]).map((provider) => provider.id),
  ).toEqual(Object.keys(MISSING));
  const bridge = fakeBridge({ ...home, "inf:auth:providers": providers });
  await openSize();
  await openWindow(bridge);
  await chooseAtWelcome("here");
  await shown('[data-connect-group="crew"]');

  // Section: the window the crowding was seen in, and the smallest window,
  // each with its band scrolled to the crew-only row.
  for (const size of [{ width: 1280, height: 900 }, SMALLEST_WINDOW]) {
    await page.viewport(size.width, size.height);
    await expect.poll(() => [...faults(), ...cutOnceScrolled()]).toEqual([]);
  }

  // Section: every width from the smallest window to a wide screen's.
  for (let width = SMALLEST_WINDOW.width; width <= WIDEST_WINDOW; width += STEP) {
    await page.viewport(width, 900);
    await expect.poll(() => faults()).toEqual([]);
  }

  // Section: the smallest window at a larger Size, whose page is narrower.
  // At 150% the band is narrower than one chip, whose words never wrap, so
  // no layout of the row can hold it whole there.
  for (const size of UI_SIZES.filter((size) => size > 100 && size < 150)) {
    await page.viewport(Math.round((SMALLEST_WINDOW.width * 100) / size), SMALLEST_WINDOW.height);
    await expect.poll(() => faults(true)).toEqual([]);
  }

  // Section: an iPhone's browser, where the web view draws the window's page.
  await page.viewport(390, 844);
  await expect.poll(() => faults(true)).toEqual([]);

  // Section: Settings, Intelligence's Add account row at every window width.
  await page.viewport(SMALLEST_WINDOW.width, 900);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Intelligence", exact: true }));
  await shown('[data-connect-chips="foot"]');
  for (let width = SMALLEST_WINDOW.width; width <= WIDEST_WINDOW; width += SETTINGS_STEP) {
    await page.viewport(width, 900);
    await expect.poll(() => apartInSettings()).toEqual([]);
  }
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
