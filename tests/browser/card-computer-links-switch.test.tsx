import type { DeviceView } from "@shared/devices";
import type { Appearance } from "@shared/preferences";
import { expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, SHOWN_ENTRY } from "./stack";
import { openWindow } from "./window";

/**
 * FORK-712: the captain asked that a card turn an address such as
 * macbook:4380/card-layouts/ into a link with no agent work, and the fork
 * puts each feature asked for behind a setting on by default. Settings,
 * Appearance, "Link your computers' addresses in cards" turns the links off
 * and on, on a card already open too, and an address with https:// links
 * either way.
 */

const TITLE = "The phone canvas demo is live";
const BODY =
  "The card layouts are at macbook:4380/card-layouts/, and the guide is https://example.com/guide.";
const ANSWER = "v5 is live at macbook:4380/phone-canvas/, beside the layouts.";
const REPLY = "Is the new phone canvas up yet?";

const MACBOOK: DeviceView = {
  id: "macbook",
  kind: "work",
  name: "macbook",
  ownName: "MacBook Pro",
  pairedAt: Date.UTC(2026, 10, 2, 17, 0),
  system: "macos",
};

const LAYOUTS = { words: "macbook:4380/card-layouts/", href: "http://macbook:4380/card-layouts/" };
const GUIDE = { words: "https://example.com/guide", href: "https://example.com/guide" };
const CANVAS = { words: "macbook:4380/phone-canvas/", href: "http://macbook:4380/phone-canvas/" };

const shown = (selector: string) => [
  ...document.querySelectorAll<HTMLElement>(`${SHOWN_ENTRY} ${selector}`),
];
const answerLinks = () =>
  shown('[data-thread-message="firstmate"] a[href]').map((link) => ({
    words: link.textContent,
    href: link.getAttribute("href"),
  }));
const bodyLinks = () =>
  inCardBody(TITLE, () =>
    [...document.querySelectorAll("a[data-inf-address]")].map((link) => ({
      words: link.textContent,
      href: link.getAttribute("href"),
    })),
  );

/**
 * Where a person presses the first letter of `words` in the shown card's
 * answer: the element drawing them, a link or plain words, and the spot
 * inside it.
 */
function answerWords(words: string): { element: HTMLElement; position: { x: number; y: number } } {
  const answer = document.querySelector(`${SHOWN_ENTRY} [data-thread-message="firstmate"]`);
  const walk = answer && document.createTreeWalker(answer, NodeFilter.SHOW_TEXT);
  for (let node = walk?.nextNode(); node; node = walk?.nextNode()) {
    const at = node.textContent?.indexOf(words) ?? -1;
    const element = node.parentElement;
    if (at < 0 || !element) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    const letter = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return {
      element,
      position: { x: letter.left + 1 - box.left, y: letter.top + letter.height / 2 - box.top },
    };
  }
  throw new Error(`The answer holds no ${words}`);
}
const pressBody = (words: string) => commands.clickWordsInFrame(`${TITLE} body`, "body", words);
const pressAnswer = async (words: string) => {
  const { element, position } = answerWords(words);
  await userEvent.click(element, { position });
  return element.tagName;
};
// One more trip into the frame gives a message a press posted time to reach the window.
const frameSettled = () =>
  inCardBody(TITLE, () => new Promise((done) => requestAnimationFrame(done)));

const switchRow = () => document.querySelector<HTMLElement>('[data-setting="computer-links"]');
const switchControl = () => switchRow()?.querySelector<HTMLElement>('[role="switch"]') ?? null;

test("Settings, Appearance turns computer links off and on, on a card already open too", async () => {
  const home = subscribed(
    await seededHome({ title: TITLE, body: BODY, answer: ANSWER, reply: REPLY }),
  );
  const read = home["inf:settings:appearance:get"];
  if (!read || typeof read === "function") throw new Error("The home reads no appearance");
  let saved: Appearance = read;
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:devices:list", [MACBOOK]);
  bridge.answer("inf:app:open-external", { ok: true });
  bridge.answer("inf:settings:appearance:get", () => saved);
  bridge.answer("inf:settings:appearance:set", (appearance) => {
    saved = appearance;
    return saved;
  });
  await page.viewport(1280, 820);
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await bodyDrawn(TITLE);
  await expect.poll(bodyLinks).toEqual([LAYOUTS, GUIDE]);
  await expect.poll(answerLinks).toEqual([CANVAS]);

  // Section: the switch is on by default, and Space turns it off and saves the choice.
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "Appearance", exact: true }));
  await expect.poll(() => switchControl()?.getAttribute("aria-checked")).toBe("true");
  expect(switchRow()?.textContent).toContain("Link your computers' addresses in cards");
  switchControl()?.focus();
  await userEvent.keyboard(" ");
  await expect.poll(() => switchControl()?.getAttribute("aria-checked")).toBe("false");
  await expect.poll(() => saved.computerLinks).toBe(false);

  // Section: back on the card, the computer's address is words, and the https one still links.
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await bodyDrawn(TITLE);
  await expect.poll(bodyLinks).toEqual([GUIDE]);
  await expect.poll(answerLinks).toEqual([]);
  expect(shown('[data-thread-message="firstmate"]')[0]?.textContent).toContain(ANSWER);

  // Section: turned on with the card open, the address links again, and a press on each opens it.
  const { useShellStore } = await import("../../src/renderer/src/app/store");
  useShellStore.getState().setComputerLinks(true);
  await expect.poll(bodyLinks).toEqual([LAYOUTS, GUIDE]);
  await expect.poll(answerLinks).toEqual([CANVAS]);
  await pressBody(LAYOUTS.words);
  expect(await pressAnswer(CANVAS.words)).toBe("A");
  await expect
    .poll(() => bridge.requests("inf:app:open-external"))
    .toEqual([[LAYOUTS.href], [CANVAS.href]]);

  // Section: off again, the addresses go back to words, and a press on those words opens nothing.
  useShellStore.getState().setComputerLinks(false);
  await expect.poll(bodyLinks).toEqual([GUIDE]);
  await expect.poll(answerLinks).toEqual([]);
  expect(
    await inCardBody(TITLE, () =>
      document.body.textContent?.includes(
        "The card layouts are at macbook:4380/card-layouts/, and the guide is",
      ),
    ),
  ).toBe(true);
  await pressBody(LAYOUTS.words);
  expect(await pressAnswer(CANVAS.words)).not.toBe("A");
  await frameSettled();
  expect(bridge.requests("inf:app:open-external")).toEqual([[LAYOUTS.href], [CANVAS.href]]);
  await expect.poll(() => saved.computerLinks).toBe(false);
});
