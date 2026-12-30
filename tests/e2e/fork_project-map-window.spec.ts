import { expect, test } from "@playwright/test";
import * as words from "../../src/panels/now/messages.generated";
import type { ACTIONS } from "../../src/shared/actions";
import * as m from "../../src/shared/i18n/messages.generated";
import { DEFAULT_LADDER } from "../../src/shared/projectStages";
import { scratchDir } from "../helpers/scratchDirs";
import { doublePress, mapBoxId, projectMap } from "./fork_projectMap";
import { commitOnMain, MAP_SEED, seedProjectMap } from "./fork_projectMapSeed";
import { askFirstmate } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { APP_CATALOG_PROMPT_MARKER } from "./mockProvider";
import { clickInBody } from "./stack";
import { boardCard, boardPage, boardViewTab, hideBoard, openBoardButton } from "./taskBoard";

/**
 * The project map in a window on another computer (FORK-2075; the captain's
 * rule that every feature is reachable from another computer's window): a
 * second app joined to the first mate's shows the Map view, draws the home's
 * canvas, opens a project, and swaps in the counts of a recheck the home ran
 * and a goal the home's first mate changed, with no box and no view moved;
 * and the first mate's pointing puts its board up on the map.
 * The home measures against the main line; the window only shows what it
 * answers.
 * Data: `seedProjectMap` at the home; a second app with its own data, joined
 * by a link the home made.
 * Completion: the window's Map tab, the canvas's level and boxes, a gate's
 * count before and after the home's main line moved, the goal box and the
 * drawing's view box before and after the home's goal changed, the hidden
 * board back on the project the first mate was asked to show, and the Map
 * tab gone once the home turned Project map off.
 * Platforms: any; no Mac-only part. Shared resources: none beyond the two
 * apps and git on scratch folders.
 * @journey-area src/panels/now/fork_map/ src/core/projectStages/ src/shared/fork_projectCanvas/
 */
const apps: LaunchedApp[] = [];
test.afterEach(async () => {
  for (const app of apps.splice(0).reverse()) await app.close().catch(() => {});
});

test("a window on another computer shows the home's project map, its recheck, its changed goal, the first mate's pointing and its switch", async () => {
  test.setTimeout(300_000);
  const homeDir = scratchDir("infinitary-project-map-home-");
  const seed = seedProjectMap(homeDir);
  const home = await launchApp({
    userDataDir: homeDir,
    withMockProvider: true,
    env: { INFINITARY_DEVICE_NAME: "MacBook Pro" },
  });
  apps.push(home);
  const invite = await home.page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
  const studio = await launchApp({
    withMockProvider: true,
    env: { INFINITARY_DEVICE_NAME: "Studio" },
  });
  apps.push(studio);
  // Joining starts the window over, so its answer may never return to this page.
  await studio.page.evaluate((link) => {
    void window.infinitary.devices.join(link);
  }, invite.link);
  await expect(studio.page.locator("[data-remote-control]")).toHaveAttribute(
    "data-remote-control",
    "in-reach",
    { timeout: 30_000 },
  );
  const { page } = studio;
  /** The home's own window asks its first mate; this window only watches. */
  const askAtHome = (action: keyof typeof ACTIONS, value: unknown) =>
    askFirstmate(home.page, APP_CATALOG_PROMPT_MARKER + JSON.stringify({ action, value }));
  const map = projectMap(page);
  const { box, drawing } = map;
  const shop = mapBoxId("p", seed.projects.SHOP);
  const alpha1 = DEFAULT_LADDER.stages[0]?.name ?? "";
  const beta = DEFAULT_LADDER.stages.find((stage) => stage.id === "beta")?.name ?? "";

  await test.step("the window's task board has the Map view, drawn from the home's map", async () => {
    await expect
      .poll(async () => (await page.evaluate(() => window.infinitary.tasks.board())).tasks.length, {
        timeout: 60_000,
      })
      .toBeGreaterThan(5);
    await openBoardButton(page).click();
    await expect(boardCard(page)).toBeVisible();
    await expect(boardViewTab(page, "map")).toBeVisible({ timeout: 30_000 });
    await clickInBody(boardViewTab(page, "map"));
    await expect(map.root).toHaveAttribute("data-map-level", "all");
    await expect(box(shop)).toContainText(MAP_SEED.shop);
    await expect(box(shop)).toContainText(
      m.projectMapStagePassing({ stage: alpha1, passing: "1", total: "3" }),
    );
    await expect(drawing).toContainText(m.projectMapGatesToGo({ count: 17 }));
  });

  await test.step("a project opens there, and a recheck the home runs swaps its counts in with no box moved", async () => {
    await doublePress(box(shop));
    await expect(map.root).toHaveAttribute("data-map-level", "project", { timeout: 30_000 });
    await expect(map.where).toHaveText(MAP_SEED.shop);
    await expect(box("g-runs-from-a-fresh-copy")).toContainText(m.projectMapGateAtTip(), {
      timeout: 30_000,
    });
    const before = await map.everyRect();
    commitOnMain(seed.shopDir, "Add a size filter");
    await clickInBody(map.again);
    await expect(box("g-runs-from-a-fresh-copy")).toContainText(
      m.projectMapGateCommitsSince({ count: 1 }),
      { timeout: 30_000 },
    );
    expect(await map.everyRect()).toEqual(before);
    await expect(map.measured).toHaveText(words.nowPanelMapMeasuredNow());
  });

  await test.step("a goal the home's first mate changes swaps in on the window's open canvas, the view where it was", async () => {
    // The home's message shows above this window's message box too and shortens
    // the card, so the view is compared by its middle and its closeness.
    const view = await map.viewMiddle();
    const chosenBefore = await map.chosen.getAttribute("data-box");
    const places = await map.everyRect();
    const swaps = await map.watchSwaps();
    await askAtHome("project-stages", {
      op: "goal",
      projectId: seed.projects.SHOP,
      stage: "beta",
      words: "A shop the neighbourhood can order from",
    });
    await expect(box("goal")).toContainText(m.projectMapGoal({ stage: beta }), {
      timeout: 30_000,
    });
    await expect(drawing).toContainText(m.projectMapGatesToGo({ count: 11 }));
    expect(await map.viewMiddle()).toEqual(view);
    expect((await swaps()).empty).toBe(false);
    await expect(map.chosen).toHaveAttribute("data-box", chosenBefore ?? "");
    // The goal moved to its new stage; every gate and task stands where it did.
    const now = await map.everyRect();
    for (const id of Object.keys(places).filter((each) => /^[gt]-/.test(each)))
      expect(now[id], id).toBe(places[id]);
  });

  await test.step("the home's first mate, asked to show a project's map, puts this window's hidden board up on it", async () => {
    // Nothing is sent from this window, so only the first mate's pointing moves its stage.
    await hideBoard(page).click();
    await expect(boardCard(page)).toBeHidden();
    await askAtHome("show-project-map", { project: "NOTE" });
    await expect(boardCard(page)).toBeVisible({ timeout: 30_000 });
    await expect(map.root).toHaveAttribute("data-map-level", "project", { timeout: 30_000 });
    await expect(map.where).toHaveText(MAP_SEED.notes);
  });

  await test.step("Project map turned off at the home takes the window's Map view away", async () => {
    await askAtHome("project-map", { on: false });
    await expect(boardCard(page)).toBeVisible();
    await expect(boardPage(page).locator("[data-task-board]")).toHaveAttribute(
      "data-board-view",
      "board",
      { timeout: 30_000 },
    );
    await expect(boardViewTab(page, "map")).toHaveCount(0);
    await expect(map.root).toHaveCount(0);
  });
});
