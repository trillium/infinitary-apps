import { expect, test } from "@playwright/test";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import { promptInput } from "./prompt";
import {
  CARD_VIEWPORT_PROMPT_MARKER,
  CARD_VIEWPORT_TITLE,
  cardWidths,
} from "./scenarios/cardWidths";
import { shownCard } from "./stack";

type Reported = { shows: { kind: string; cardId?: string }; inFront: boolean; via: string };

// The captain's "know which card is at the forefront of the web of the desktop application"
// (docs/devices.md, "What is in front of the captain"): the real window tells the core which card
// it shows, through the real preload bridge and the real home, which lists `view-front`.
// biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture signature.
test("the window reports the card it shows to its home, and the home takes it", async ({}) => {
  const homeDir = scratchDir("infinitary-view-front-home-");
  const launched = await launchApp({
    scenarios: [cardWidths],
    withMockProvider: true,
    homeDir,
    env: {
      CFFIXED_USER_HOME: homeDir,
      INFINITARY_LOCAL_CODESIGN_DIR: `${homeDir}/local-codesign`,
    },
  });
  try {
    const { app, page } = launched;
    // The home's own handler still answers: each report is kept and its answer noted, so a
    // report the home refused would show here.
    await app.evaluate(({ ipcMain }) => {
      const channel = "inf:view:front";
      const handlers = (
        ipcMain as typeof ipcMain & {
          _invokeHandlers: Map<string, Parameters<typeof ipcMain.handle>[1]>;
        }
      )._invokeHandlers;
      const front = handlers.get(channel);
      if (!front) throw new Error("The front report handler is missing.");
      const seen: { report: unknown; answer: unknown }[] = [];
      (globalThis as typeof globalThis & { fronts?: typeof seen }).fronts = seen;
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, async (event, ...args) => {
        const answer = await front(event, ...args);
        seen.push({ report: args[0], answer });
        return answer;
      });
    });
    const input = promptInput(page);
    await input.fill(`${SPAWN_PROMPT_MARKER} ${CARD_VIEWPORT_PROMPT_MARKER}`);
    await input.press("Enter");
    await expect(shownCard(page, CARD_VIEWPORT_TITLE)).toBeVisible({ timeout: 30_000 });
    const emitted = (await page.evaluate(() => window.infinitary.cards.list())).find(
      (card) => card.title === CARD_VIEWPORT_TITLE,
    );
    expect(emitted?.id).toBeTruthy();
    const kept = () =>
      app.evaluate(
        () =>
          (globalThis as typeof globalThis & { fronts?: { report: unknown; answer: unknown }[] })
            .fronts ?? [],
      );
    await expect
      .poll(async () => (await kept()).map((row) => (row.report as Reported).shows.cardId))
      .toContain(emitted?.id);
    const last = (await kept()).filter(
      (row) => (row.report as Reported).shows.cardId === emitted?.id,
    );
    expect(last.at(-1)).toMatchObject({
      report: { shows: { kind: "card", cardId: emitted?.id }, via: "window" },
      answer: { ok: true },
    });
  } finally {
    await launched.close();
  }
});
