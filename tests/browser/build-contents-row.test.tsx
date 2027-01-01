import type { BuildContents } from "@shared/buildContents";
import type { Appearance } from "@shared/preferences";
import { afterAll, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * What's in this build (docs/alpha.md, "Fork versions"): the fork's owner asked that each build
 * carry a plain-words list of the features and tasks that landed in it, to tell which features an
 * installed build has. Settings → General lists them under Version, newest first, reachable by
 * keyboard, and its switch hides the list.
 */

const CONTENTS: BuildContents = [
  {
    id: "fleet-upgrade",
    title: "One script upgrades every computer in the fleet",
    kind: "feature",
    landed: "2026-12-17",
  },
  {
    id: "choice-leaves-at-once",
    title: "A choice moves to the next card at once",
    kind: "improvement",
    landed: "2026-12-14",
  },
  {
    id: "devices-keep-sharing",
    title: "Devices keep sharing the first mate after a sleep",
    kind: "fix",
    landed: "2026-12-11",
  },
  {
    id: "task-key-names",
    title: "Task keys carry the project's name",
    kind: "feature",
    landed: "2026-12-02",
  },
  {
    id: "observe-in-fork-builds",
    title: "Observe opens in fork builds",
    kind: "feature",
    landed: "2026-11-30",
  },
];

const row = () => document.querySelector<HTMLElement>('[data-setting="build-contents"]');
const listed = () =>
  [...document.querySelectorAll<HTMLElement>("[data-build-change]")].map((each) =>
    [...each.children].map((part) => part.textContent),
  );
const control = () => row()?.querySelector<HTMLElement>('[role="switch"]') ?? null;

afterAll(async () => {
  await cdp().send("Emulation.setTimezoneOverride", { timezoneId: "" });
});

test("Settings lists what's in this build newest first, shows the rest by keyboard and hides it with its switch", async () => {
  // West of UTC, where a bare date read as midnight UTC would name the day before.
  await cdp().send("Emulation.setTimezoneOverride", { timezoneId: "Pacific/Honolulu" });
  const home = freshHome();
  const read = home["inf:settings:appearance:get"];
  if (!read || typeof read === "function") throw new Error("The home reads no appearance");
  let saved: Appearance = read;
  const bridge = fakeBridge({ ...home, "inf:app:build-contents": CONTENTS });
  bridge.answer("inf:settings:appearance:get", () => saved);
  bridge.answer("inf:settings:appearance:set", (appearance) => {
    saved = appearance;
    return saved;
  });
  await openSize();
  await openWindow(bridge);
  await userEvent.click(page.getByRole("button", { name: "Settings", exact: true }));
  await userEvent.click(page.getByRole("tab", { name: "General", exact: true }));

  // Section: the three newest changes, each with its kind and the day it landed.
  await expect.poll(listed).toEqual([
    ["One script upgrades every computer in the fleet\u2003feature", "Dec 17, 2026"],
    ["A choice moves to the next card at once\u2003improvement", "Dec 14, 2026"],
    ["Devices keep sharing the first mate after a sleep\u2003fix", "Dec 11, 2026"],
  ]);
  expect(row()?.textContent).toContain("5 changes");
  expect(control()?.getAttribute("aria-checked")).toBe("true");

  // Section: Show more by keyboard lists the rest, and focus goes to the first one it revealed.
  const more = row()?.querySelector<HTMLElement>("[data-build-contents-more]");
  if (!more) throw new Error("The list offers no Show more");
  more.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => listed().length).toBe(5);
  expect(document.activeElement?.getAttribute("data-build-change")).toBe("task-key-names");

  // Section: the switch hides the list, keeps itself in reach and saves the choice.
  control()?.focus();
  await userEvent.keyboard(" ");
  await expect.poll(listed).toEqual([]);
  expect(control()?.getAttribute("aria-checked")).toBe("false");
  await expect.poll(() => saved.buildContents).toBe(false);
});
