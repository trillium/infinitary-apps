import type { DeviceView } from "@shared/devices";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, SHOWN_ENTRY } from "./stack";
import { openWindow } from "./window";

/**
 * A computer's short name with a port, as a private network such as
 * Tailscale's answers for, links in a card's body and thread to its http
 * address, but only for the person's own computers
 * (infinitary-labs/infinitary-apps#660): a computer by the name it shows or
 * the host it was added at, never a phone, a dotted address's first label or
 * a name that is none of theirs. The window reads the names from the device
 * list, and again when it changes.
 */

const TITLE = "The settings preview is up";
const BODY =
  "The crewmate's preview of the new settings page runs at build-box:8300, with a copy at lab:8300.";
const ANSWER = "The preview is at build-box:8300, and the runs at studio:3000/runs.";
const REPLY = "Do pocket:8080 and lab:22 answer too?";
const PAIRED_AT = Date.UTC(2026, 10, 2, 17, 0);

const BUILD_BOX: DeviceView = {
  id: "build-box",
  kind: "work",
  name: "build-box",
  ownName: "Mac mini",
  pairedAt: PAIRED_AT,
  system: "macos",
};
const STUDIO: DeviceView = {
  id: "studio",
  kind: "work",
  name: "Mac Studio",
  remoteLogin: "sam@studio",
  pairedAt: PAIRED_AT,
  system: "macos",
};
const LAB: DeviceView = {
  id: "lab",
  kind: "work",
  name: "Lab Mac",
  remoteLogin: "sam@lab.local",
  pairedAt: PAIRED_AT,
  system: "macos",
};
const POCKET: DeviceView = {
  id: "pocket",
  kind: "view",
  name: "pocket",
  pairedAt: PAIRED_AT,
  system: "ios",
};

const shown = (selector: string) => [
  ...document.querySelectorAll<HTMLElement>(`${SHOWN_ENTRY} ${selector}`),
];
const links = (who: string) =>
  shown(`[data-thread-message="${who}"] a[href]`).map((link) => ({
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

test("a card's body and thread link the person's own computers by short name and port, and nothing else", async () => {
  const home = subscribed(
    await seededHome({ title: TITLE, body: BODY, answer: ANSWER, reply: REPLY }),
  );
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:devices:list", [BUILD_BOX, STUDIO, LAB, POCKET]);
  bridge.answer("inf:app:open-external", { ok: true });
  await page.viewport(1280, 820);
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await bodyDrawn(TITLE);

  // Section: the computer by the name it shows and the one by the host it was added at link.
  await expect
    .poll(() => links("firstmate"))
    .toEqual([
      { words: "build-box:8300", href: "http://build-box:8300" },
      { words: "studio:3000/runs", href: "http://studio:3000/runs" },
    ]);
  await expect
    .poll(bodyLinks)
    .toEqual([{ words: "build-box:8300", href: "http://build-box:8300" }]);

  // Section: a phone's name and a dotted address's first label stay words.
  expect(shown('[data-thread-message="captain"]')[0]?.textContent).toContain(REPLY);
  expect(links("captain")).toEqual([]);

  // Section: a click asks the opener for the http address.
  const [link] = shown('[data-thread-message="firstmate"] a[href]');
  if (!link) throw new Error("The answer drew no link");
  await userEvent.click(link);
  await expect
    .poll(() => bridge.requests("inf:app:open-external"))
    .toEqual([["http://build-box:8300"]]);

  // Section: the lab computer renamed lab links where the words already name it.
  bridge.push("inf:devices", [
    BUILD_BOX,
    STUDIO,
    { ...LAB, name: "lab", ownName: "Lab Mac" },
    POCKET,
  ]);
  await expect.poll(() => links("captain")).toEqual([{ words: "lab:22", href: "http://lab:22" }]);
  await expect.poll(bodyLinks).toEqual([
    { words: "build-box:8300", href: "http://build-box:8300" },
    { words: "lab:8300", href: "http://lab:8300" },
  ]);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
