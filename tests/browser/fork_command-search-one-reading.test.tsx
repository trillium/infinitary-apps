import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { shown } from "./devicesTab";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

// The captain's report that command search was "unusably slow" to choose in: each key and each
// pointer move read the whole window again for every command listed, about 200 ms a press.

/** The document search each reading of the window makes once (`windowFacts` in shellCommands.ts). */
const ONE_PER_READING = "[data-picture-viewer], [data-file-viewer]";

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="option"][data-command]')];
const chosen = () => rows().findIndex((row) => row.ariaSelected === "true");

test("choosing another command reads the window for the list, not for each command", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  await openSize();
  await openWindow(bridge);
  await shown("[data-prompt-dock] textarea");
  bridge.push("inf:keyboard:command", { command: "commands.search" });
  await shown("[data-command-search] input");
  await expect.poll(() => rows().length).toBeGreaterThan(20);
  await expect.poll(chosen).toBe(0);

  let readings = 0;
  const search = document.querySelector.bind(document);
  document.querySelector = ((selector: string) => {
    if (selector === ONE_PER_READING) readings += 1;
    return search(selector);
  }) as typeof document.querySelector;
  try {
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(chosen).toBe(1);
  } finally {
    document.querySelector = search;
  }

  expect(readings).toBeGreaterThan(0);
  // A change behind the search may draw the list again meanwhile; each draw is one reading.
  expect(readings).toBeLessThan(10);
});
