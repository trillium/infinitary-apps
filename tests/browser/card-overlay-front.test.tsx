import { CARD_OVERLAY_ATTRIBUTE } from "@shared/cardOverlay";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { answerStack, stageAtRest } from "./stack";
import { openWindow } from "./window";

/**
 * The captain: "know which card is at the forefront of the web of the desktop application"
 * (docs/devices.md, "What is in front of the captain"). A panel is loaded warm before anyone
 * sees it, so it says what it shows only once the key shows it: `start` answers when it is
 * summoned, and a page whose first reads failed never says anything.
 */
const TITLES = ["Merge the login fix", "Turn on nightly backups"];
const PANEL = { width: 592, height: 945 };

async function panel(start: () => Promise<{ cardId: string | null }>) {
  const home = await seededHome({ titles: TITLES });
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:overlay:start", start);
  bridge.answer("inf:overlay:ready", { ok: true });
  bridge.answer("inf:overlay:pointer", { ok: true });
  bridge.answer("inf:overlay:wide", { ok: true });
  bridge.answer("inf:overlay:hide", { ok: true });
  document.documentElement.setAttribute(CARD_OVERLAY_ATTRIBUTE, "");
  await page.viewport(PANEL.width, PANEL.height);
  return bridge;
}

test("a warm panel reports nothing while its start is held, then one report naming the shown card", async () => {
  let summon: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    summon = resolve;
  });
  const bridge = await panel(async () => {
    await held;
    return { cardId: null };
  });
  await openWindow(bridge);
  // The page is mounted and drawn behind the held start; give its reporter every chance to speak.
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(bridge.requests("inf:view:front")).toEqual([]);

  summon();
  await expect.element(page.getByRole("region", { name: TITLES[0], exact: true })).toBeVisible();
  await stageAtRest();
  await expect.poll(() => bridge.requests("inf:view:front").length).toBe(1);
  const [[report]] = bridge.requests("inf:view:front") as [[Record<string, unknown>]];
  expect(report).toMatchObject({ via: "panel", shows: { kind: "card", cardId: "front-1" } });
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
