import { expect, test } from "@playwright/test";
import { openDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import * as words from "../../src/panels/now/messages.generated";
import { BOARD_MAP_COMMAND } from "../../src/panels/now/words";
import { ACTIONS } from "../../src/shared/actions";
import * as m from "../../src/shared/i18n/messages.generated";
import { panelCommandId } from "../../src/shared/keyboard";
import { DEFAULT_APPEARANCE } from "../../src/shared/preferences";
import { DEFAULT_LADDER, DEFAULT_TRACKS, type StageId } from "../../src/shared/projectStages";
import { scratchDir } from "../helpers/scratchDirs";
import { doublePress, mapBoxId, pointerOn, projectMap, wheelOn } from "./fork_projectMap";
import { commitOnMain, MAP_SEED, seedProjectMap } from "./fork_projectMapSeed";
import { askFirstmate } from "./lastTurn";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { APP_CATALOG_PROMPT_MARKER } from "./mockProvider";
import { feedLine, recordCard } from "./rails";
import { clickInBody } from "./stack";
import { boardCard, boardPage, boardViewTab, hideBoard, openBoardButton } from "./taskBoard";
import {
  commandSearch,
  focusOn,
  pressKey,
  pressWindowKey,
  runFromSearch,
  typeInto,
} from "./windowKeys";

/**
 * The project map as a canvas on the task board (FORK-2075, the captain's
 * "canvas view" and "stable while reevaluated"): a Map view beside Board,
 * Backlog and Done draws every project in the stage it works toward with a
 * wire to its goal, and Enter opens one project into a frame a stage with
 * its gates, results and the tasks under them. The keys choose, step the
 * stages, zoom, pan and find; finished work opens from its stack in place;
 * a corner map moves the view; and a recheck of how far the main line moved
 * swaps its counts in without moving a box or the camera. The first mate
 * opens the view by its catalog line, and the Project map switch takes the
 * view away.
 *
 * Data: `seedProjectMap`: storefront (SHOP) on the production track heading
 * for Release, one Alpha 1 gate passing, one partly, one failing, an own
 * Beta gate, nine tasks linked to gates and a stage, three of them finished
 * under one gate; trail-maps (MAPS) heading for Beta with nothing checked;
 * field-notes (NOTE) on the personal track; pond-log (POND) with nothing
 * recorded.
 * Completion: the canvas's level, the boxes drawn and where, the chosen
 * box, the drawing's view box, the words under the canvas, Find's count,
 * the measure's age, and the Activity line of the first mate's pointing.
 * Platforms: any; no Mac-only part. Shared resources: none beyond the app
 * and git on scratch folders.
 * @journey-area src/panels/now/fork_map/ src/core/projectStages/ src/shared/fork_projectCanvas/
 */

const stageOf = (id: StageId) => {
  const stage = DEFAULT_LADDER.stages.find((each) => each.id === id);
  if (!stage) throw new Error(`The ladder has no stage ${id}.`);
  return stage;
};
const gateOf = (id: string) => {
  const gate = DEFAULT_LADDER.gates.find((each) => each.id === id);
  if (!gate) throw new Error(`The ladder has no gate ${id}.`);
  return gate;
};
const trackName = (id: string) => DEFAULT_TRACKS.find((each) => each.id === id)?.name ?? "";
/** A stage's frame title on a project's canvas. */
const frameTitle = (id: StageId) => `${stageOf(id).name}\u2003${stageOf(id).line}`;

test("the project map draws every project and one project's gates on the task board, by keys, stable while it rechecks", async () => {
  test.setTimeout(420_000);
  const userDataDir = scratchDir("infinitary-project-map-");
  const seed = seedProjectMap(userDataDir);
  // With Appearance's "Open the conversation when you send a message" off, an
  // ask moves nothing on the stage, so the board is where the first mate's
  // act left it. On, the conversation comes up once the core has taken the
  // message, which a real first mate's act follows by seconds and the
  // scripted one's overtakes: its pointing would land under the conversation.
  const db = openDatabase(userDataDir);
  new SettingsStore(db).setAppearance({ ...DEFAULT_APPEARANCE, sendOpensConversation: false });
  db.close();
  const launched = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { app, page } = launched;
    await resizeWindow(app, page, { width: 1440, height: 900 });
    const board = () => boardPage(page);
    const map = projectMap(page);
    const { box, chosen, read, find, count, canvas, drawing, viewBox, rectOf, everyRect } = map;
    const level = (name: "all" | "project") =>
      expect(map.root).toHaveAttribute("data-map-level", name, { timeout: 30_000 });
    const ask = (action: keyof typeof ACTIONS, value: unknown) =>
      askFirstmate(page, APP_CATALOG_PROMPT_MARKER + JSON.stringify({ action, value }));
    const shop = mapBoxId("p", seed.projects.SHOP);
    const trail = mapBoxId("p", seed.projects.MAPS);
    const notes = mapBoxId("p", seed.projects.NOTE);
    const pond = mapBoxId("p", seed.projects.POND);
    const shopGoal = mapBoxId("pg", seed.projects.SHOP);
    const stack = "s-g-runs-from-a-fresh-copy";
    const release = stageOf("release").name;
    const alpha1 = stageOf("alpha-1").name;

    await expect
      .poll(async () => (await page.evaluate(() => window.infinitary.tasks.board())).tasks.length)
      .toBeGreaterThan(5);

    await test.step("Map sits beside the board's views, and Show the project map opens it with the keyboard on the canvas", async () => {
      await openBoardButton(page).click();
      await expect(boardCard(page)).toBeVisible();
      await expect(boardViewTab(page, "map")).toBeVisible();
      await expect(boardViewTab(page, "map")).toContainText(words.nowPanelMapView());
      // Every view shares one row, Map among them, and the chips and Find stay
      // together, in that row or the next (docs/task-board.md).
      const rows = await boardViewTab(page, "board").evaluate((first) => {
        const middle = (control: Element) => {
          const box = control.getBoundingClientRect();
          return box.top + box.height / 2;
        };
        const all = (selector: string) => [...first.ownerDocument.querySelectorAll(selector)];
        return {
          views: all("[data-board-view-tab]").map(middle),
          narrowing: all("[data-board-chip], [data-board-find]").map(middle),
        };
      });
      expect(rows.views.length).toBeGreaterThan(4);
      expect(Math.max(...rows.views) - Math.min(...rows.views)).toBeLessThanOrEqual(1);
      expect(rows.narrowing.length).toBeGreaterThan(2);
      expect(Math.max(...rows.narrowing) - Math.min(...rows.narrowing)).toBeLessThanOrEqual(1);
      await runFromSearch(app, page, panelCommandId("now", BOARD_MAP_COMMAND));
      await expect(boardViewTab(page, "map")).toHaveAttribute("aria-pressed", "true");
      await level("all");
      await expect(canvas).toBeFocused();
      // The board's own Find steps aside: the map has its own.
      await expect(board().locator("[data-board-find]")).toBeHidden();
    });

    await test.step("every project stands in the stage it works toward, in its track's frame, with a wire to its goal", async () => {
      for (const column of [
        "c-none",
        "c-alpha-1",
        "c-alpha-2",
        "c-beta",
        "c-pre-release",
        "c-release",
      ])
        await expect(box(column)).toBeVisible();
      await expect(box("c-none")).toContainText(m.projectMapNotChecked());
      await expect(box(shop)).toContainText(MAP_SEED.shop);
      await expect(box(shop)).toContainText(
        m.projectMapStagePassing({ stage: alpha1, passing: "1", total: "3" }),
      );
      // The board's own counts for the project, with the one decision card the seed put up.
      const counts = (await page.evaluate(() => window.infinitary.tasks.board())).projects.find(
        (project) => project.id === seed.projects.SHOP,
      )?.counts;
      expect(counts?.waitingOnYou).toBe(1);
      // Open work is what waits to start and what is under way.
      const open = (counts?.open ?? 0) + (counts?.active ?? 0);
      await expect(box(shop)).toContainText(
        m.projectMapOpenOnYou({ open: String(open), waiting: "1" }),
      );
      // storefront works toward Alpha 1; the other two have no result yet.
      expect((await rectOf(shop)).x).toBe((await rectOf("c-alpha-1")).x);
      expect((await rectOf(trail)).x).toBe((await rectOf("c-none")).x);
      expect((await rectOf(notes)).x).toBe((await rectOf("c-none")).x);
      await expect(box(shopGoal)).toContainText(m.projectMapGoal({ stage: release }));
      expect((await rectOf(shopGoal)).x).toBe((await rectOf("c-release")).x);
      expect((await rectOf(shopGoal)).y).toBe((await rectOf(shop)).y);
      await expect(drawing).toContainText(m.projectMapGatesToGo({ count: 17 }));
      await expect(drawing).toContainText(m.projectMapGatesToGo({ count: 11 }));
      await expect(drawing).toContainText(trackName("production"));
      await expect(drawing).toContainText(trackName("personal"));
      // A project with no goal has no goal box and no wire, and says so.
      await expect(box(pond)).toContainText(m.projectMapNoGoal());
      await expect(box(mapBoxId("pg", seed.projects.POND))).toHaveCount(0);
      await expect(drawing).toContainText(m.projectMapTrackNotSet());
      // Six columns do not read fitted to the card, so the canvas opens on the chosen project
      // at a reading size with the corner map; fitted whole, it needs none.
      await expect(map.mini).toBeVisible();
      const opened = await viewBox();
      await pressKey(canvas, "0");
      await expect(map.mini).toHaveCount(0);
      expect((await viewBox())[2]).toBeGreaterThan(opened[2] ?? 0);
    });

    await test.step("the arrows choose a project and its goal, and the chosen box says what it is", async () => {
      await expect(chosen).toHaveAttribute("data-box", shop);
      await expect(read).toContainText(MAP_SEED.shop);
      await expect(read).toContainText(m.projectMapSaysProjectGoal({ count: 17, stage: release }));
      await expect(read).toContainText(words.nowPanelMapHintProject());
      await page.keyboard.press("ArrowRight");
      await expect(chosen).toHaveAttribute("data-box", shopGoal);
      await expect(read).toContainText(MAP_SEED.shopGoal);
      await page.keyboard.press("ArrowLeft");
      await expect(chosen).toHaveAttribute("data-box", shop);
      await page.keyboard.press("ArrowDown");
      await expect(chosen).not.toHaveAttribute("data-box", shop);
      await page.keyboard.press("ArrowUp");
      await expect(chosen).toHaveAttribute("data-box", shop);
    });

    await test.step("Enter opens a project: a frame a stage, each gate with its result, date and kind, and the tasks under it", async () => {
      await page.keyboard.press("Enter");
      await level("project");
      await expect(map.where).toHaveText(MAP_SEED.shop);
      await expect(canvas).toBeFocused();
      await expect(chosen).toHaveAttribute("data-box", "now");
      await expect(box("now")).toContainText(m.projectMapNowWorking({ stage: alpha1 }));
      await expect(box("goal")).toContainText(m.projectMapGoal({ stage: release }));
      await expect(drawing).toContainText(frameTitle("alpha-1"));
      await expect(drawing).toContainText(frameTitle("release"));
      const resultOn = (status: string) =>
        new RegExp(`${m.projectMapGateResult({ status, date: "" })}\\w+ \\d+`);
      await expect(box("g-runs-from-a-fresh-copy")).toContainText(
        resultOn(m.projectMapGatePasses()),
      );
      await expect(box("g-runs-from-a-fresh-copy")).toContainText(m.projectMapGateShared());
      await expect(box("g-main-journey-works")).toContainText(resultOn(m.projectMapGatePartly()));
      await expect(box("g-checks-run-on-every-change")).toContainText(
        resultOn(m.projectMapGateFails()),
      );
      await expect(box("g-saved-data-survives")).toContainText(m.projectMapGateUnchecked());
      await expect(box(`g-${MAP_SEED.ownGate}`)).toContainText(m.projectMapGateOwn());
      // A task stands under the gate it serves, in the gate's column.
      const gate = await rectOf("g-main-journey-works");
      const task = await rectOf("t-shop-checkout");
      expect(task.x).toBe(gate.x);
      expect(task.y).toBeGreaterThan(gate.y + gate.height);
      const checkoutKey = (await page.evaluate(() => window.infinitary.tasks.board())).tasks.find(
        (each) => each.id === "shop-checkout",
      )?.key;
      await expect(box("t-shop-checkout")).toContainText(checkoutKey ?? "no key");
      // The chosen task says its whole title, however the box cut it.
      await pointerOn(box("t-shop-checkout"));
      await expect(read).toContainText(MAP_SEED.checkout);
      await expect(read).toContainText(words.nowPanelMapHintTask());
      // Three lines for the task, two for Now: the canvas keeps its size and its closeness.
      const size = await canvas.boundingBox();
      const view = (await viewBox()).slice(2);
      await pointerOn(box("now"));
      await expect(chosen).toHaveAttribute("data-box", "now");
      await expect(read).not.toContainText(words.nowPanelMapHintTask());
      expect(await canvas.boundingBox()).toEqual(size);
      expect((await viewBox()).slice(2)).toEqual(view);
      // Work aimed at Beta with no gate stands under Other work there.
      const other = await rectOf("o-beta");
      expect((await rectOf("t-shop-search")).x).toBe(other.x);
      await expect(map.stages).toHaveCount(5);
      await expect(map.stages.first()).toContainText(alpha1);
      await expect(map.stages.first()).toContainText(
        words.nowPanelMapStageCount({ passing: "1", total: "3" }),
      );
      await expect(map.keys).toHaveText(words.nowPanelMapKeysProject());
      // Esc goes back to every project with this one chosen, and Enter opens it again.
      await pressKey(canvas, "Escape");
      await level("all");
      await expect(chosen).toHaveAttribute("data-box", shop);
      await expect(map.keys).toHaveText(words.nowPanelMapKeysAll());
      await page.keyboard.press("Enter");
      await level("project");
      await expect(chosen).toHaveAttribute("data-box", "now");
    });

    await test.step("right and left step the stages, and down and up choose in a stage", async () => {
      const current = (stage: StageId) =>
        expect(map.stage(stage)).toHaveAttribute("aria-current", "step");
      await pressKey(canvas, "ArrowRight");
      await expect(chosen).toHaveAttribute("data-box", "g-saved-data-survives");
      await current("alpha-2");
      await page.keyboard.press("ArrowRight");
      await expect(chosen).toHaveAttribute("data-box", "g-security-basics");
      await current("beta");
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      await expect(chosen).toHaveAttribute("data-box", "g-runs-from-a-fresh-copy");
      await current("alpha-1");
      await page.keyboard.press("ArrowDown");
      await expect(chosen).toHaveAttribute("data-box", "t-shop-setup");
      await page.keyboard.press("ArrowUp");
      await expect(chosen).toHaveAttribute("data-box", "g-runs-from-a-fresh-copy");
      const fresh = gateOf("runs-from-a-fresh-copy");
      await expect(read).toContainText(fresh.name);
      await expect(read).toContainText(m.projectMapSaysGateHow({ how: fresh.how }));
    });

    await test.step("plus, minus and 0 zoom, Shift and an arrow pan, dragging pans and Ctrl with the wheel zooms", async () => {
      await page.keyboard.press("0");
      const fitted = await viewBox();
      await page.keyboard.press("+");
      await expect.poll(async () => (await viewBox())[2]).toBeLessThan(fitted[2] ?? 0);
      const zoomed = await viewBox();
      await page.keyboard.press("Shift+ArrowRight");
      await expect.poll(async () => (await viewBox())[0]).toBeGreaterThan(zoomed[0] ?? 0);
      const panned = await viewBox();
      expect(panned[2]).toBeCloseTo(zoomed[2] ?? 0, 3);
      // A drag to the right brings what stood to the left into view.
      await pointerOn(canvas, { x: 0.5, y: 0.02 }, [
        { dx: 40, dy: 0 },
        { dx: 40, dy: 0 },
        { dx: 40, dy: 0 },
      ]);
      await expect.poll(async () => (await viewBox())[0]).toBeLessThan(panned[0] ?? 0);
      const dragged = await viewBox();
      expect(dragged[2]).toBeCloseTo(zoomed[2] ?? 0, 3);
      // The press ended a drag, so it chose nothing.
      await expect(chosen).toHaveAttribute("data-box", "g-runs-from-a-fresh-copy");
      await wheelOn(canvas, { x: 0, y: -240 }, true);
      await expect.poll(async () => (await viewBox())[2]).toBeLessThan(dragged[2] ?? 0);
      const wheeled = await viewBox();
      // The wheel alone pans.
      await wheelOn(canvas, { x: 0, y: 60 });
      await expect.poll(async () => (await viewBox())[1]).toBeGreaterThan(wheeled[1] ?? 0);
      expect((await viewBox())[2]).toBeCloseTo(wheeled[2] ?? 0, 3);
      await page.keyboard.press("-");
      await page.keyboard.press("0");
      await expect.poll(viewBox).toEqual(fitted);
    });

    await test.step("the corner map shows the stages with the part in view, and a press on it moves the view there", async () => {
      await expect(map.mini).toBeVisible();
      await page.keyboard.press("+");
      await page.keyboard.press("+");
      const before = await viewBox();
      // Its outline is the part in view.
      const outline = map.mini.locator("[data-mini-view]");
      await expect(outline).toHaveAttribute("x", String(before[0]));
      await expect(outline).toHaveAttribute("width", String(before[2]));
      await pointerOn(map.mini, { x: 0.96, y: 0.5 });
      await expect.poll(async () => (await viewBox())[0]).toBeGreaterThan(before[0] ?? 0);
      // The view moved and kept its size.
      expect((await viewBox())[2]).toBeCloseTo(before[2] ?? 0, 3);
      await pressKey(canvas, "0");
    });

    await test.step("finished work is a stack that Enter opens in place and Esc closes, moving nothing else", async () => {
      const pile = map.stack(stack);
      await expect(pile).toHaveAttribute("data-stacked", "");
      await expect(pile).toContainText(m.projectMapStackTitle({ count: 3 }));
      await expect(box("t-shop-seed")).toHaveCount(0);
      // A gate with no finished work has no stack.
      await expect(map.stack("s-g-checks-run-on-every-change")).toHaveCount(0);
      const before = await everyRect();
      await page.keyboard.press("ArrowDown");
      await expect(chosen).toHaveAttribute("data-box", "t-shop-setup");
      await expect(read).toContainText(words.nowPanelMapHintStack());
      await page.keyboard.press("Enter");
      await expect(box("t-shop-seed")).toBeVisible();
      await expect(box("t-shop-env")).toBeVisible();
      await expect(pile).not.toHaveAttribute("data-stacked", "");
      const opened = await everyRect();
      for (const [id, rect] of Object.entries(before)) expect(opened[id]).toBe(rect);
      // The cards stand under the top one, in its column.
      expect((await rectOf("t-shop-seed")).x).toBe((await rectOf("t-shop-setup")).x);
      expect((await rectOf("t-shop-seed")).y).toBeGreaterThan((await rectOf("t-shop-setup")).y);
      await expect(chosen).toHaveAttribute("data-box", "t-shop-setup");
      await page.keyboard.press("ArrowDown");
      await expect(chosen).toHaveAttribute("data-box", "t-shop-seed");
      // Esc closes the stack the choice is in: its top card stands for it again.
      await page.keyboard.press("Escape");
      await expect(box("t-shop-seed")).toHaveCount(0);
      await level("project");
      await expect(chosen).toHaveAttribute("data-box", "t-shop-setup");
      expect(await everyRect()).toEqual(before);
    });

    await test.step("Stack finished work opens every stack and stacks them again", async () => {
      await expect(map.stacking).toBeChecked();
      await clickInBody(map.stacking);
      await expect(map.stacking).not.toBeChecked();
      await expect(box("t-shop-seed")).toBeVisible();
      await expect(drawing.locator("[data-stacked]")).toHaveCount(0);
      await clickInBody(map.stacking);
      await expect(map.stacking).toBeChecked();
      await expect(box("t-shop-seed")).toHaveCount(0);
      await focusOn(canvas);
    });

    await test.step("Find matches a title, a gate's evidence and a key on both levels, and N walks them", async () => {
      const still = { view: await viewBox(), chosen: await chosen.getAttribute("data-box") };
      await page.keyboard.press("/");
      await expect(find).toBeFocused();
      // Letters that are the canvas's keys are only letters here.
      await typeInto(find, "n0f+");
      await expect(find).toHaveValue("n0f+");
      await expect(count).toHaveText(words.nowPanelMapFindNone());
      expect(await viewBox()).toEqual(still.view);
      await expect(chosen).toHaveAttribute("data-box", still.chosen ?? "");
      await expect(map.full).toHaveAttribute("aria-pressed", "false");
      // Nothing matches, so Enter walks nowhere.
      await page.keyboard.press("Enter");
      await expect(chosen).toHaveAttribute("data-box", still.chosen ?? "");
      await find.fill("checkout");
      // The gate's evidence, the task under it and a task under another gate.
      await expect(count).toHaveText(words.nowPanelMapFindHere({ count: 3 }));
      await expect(box("g-main-journey-works")).toHaveAttribute("data-found", "");
      await expect(box("t-shop-checkout")).toHaveAttribute("data-found", "");
      await expect(box("g-security-basics")).toHaveAttribute("data-dim", "");
      await page.keyboard.press("Enter");
      await expect(count).toHaveText(words.nowPanelMapFindAt({ at: "1", count: "3" }));
      await expect(chosen).toHaveAttribute("data-box", "g-main-journey-works");
      await page.keyboard.press("Escape");
      await expect(canvas).toBeFocused();
      await page.keyboard.press("n");
      await expect(chosen).toHaveAttribute("data-box", "t-shop-checkout");
      await page.keyboard.press("n");
      await expect(chosen).toHaveAttribute("data-box", "t-shop-alerts");
      await expect(count).toHaveText(words.nowPanelMapFindAt({ at: "3", count: "3" }));
      await page.keyboard.press("Shift+N");
      await expect(chosen).toHaveAttribute("data-box", "t-shop-checkout");
    });

    await test.step("a match a stack hides shows on the stack's top card, and one in another project opens that project", async () => {
      await find.fill(MAP_SEED.seedProducts);
      await expect(count).toHaveText(words.nowPanelMapFindHere({ count: 1 }));
      await find.press("Enter");
      await expect(chosen).toHaveAttribute("data-box", "t-shop-setup");
      await expect(read).toContainText(words.nowPanelMapHintFound());
      const offlineKey = (await page.evaluate(() => window.infinitary.tasks.board())).tasks.find(
        (each) => each.id === "trail-offline",
      )?.key;
      await find.fill(offlineKey ?? "no key");
      await expect(count).toHaveText(
        words.nowPanelMapFindCountProject({ here: "0", elsewhere: "1" }),
      );
      await find.press("Enter");
      await level("project");
      await expect(map.where).toHaveText(MAP_SEED.trail);
      await expect(chosen).toHaveAttribute("data-box", "t-trail-offline");
      await expect(box("o-alpha-1")).toContainText(m.projectMapOtherWork());
    });

    await test.step("on every project's canvas a project's box counts the matches inside it, and a goal is found by its words", async () => {
      await find.press("Escape");
      await page.keyboard.press("Backspace");
      await level("all");
      await expect(chosen).toHaveAttribute("data-box", trail);
      await find.fill("checkout");
      await expect(count).toHaveText(words.nowPanelMapFindCountAll({ here: "0", inside: "3" }));
      await expect(map.badge(shop)).toHaveText(words.nowPanelMapFindInside({ count: 3 }));
      await expect(box(notes)).toHaveAttribute("data-dim", "");
      await find.fill(m.projectMapGoal({ stage: stageOf("beta").name }));
      await expect(count).toHaveText(words.nowPanelMapFindHere({ count: 1 }));
      await find.press("Enter");
      await expect(chosen).toHaveAttribute("data-box", mapBoxId("pg", seed.projects.MAPS));
      // A state and a gate's name are found inside the project that holds them.
      const oneInside = words.nowPanelMapFindCountAll({ here: "0", inside: "1" });
      await find.fill(m.projectMapGatePartly());
      await expect(count).toHaveText(oneInside);
      await find.fill(MAP_SEED.ownGateName);
      await expect(count).toHaveText(oneInside);
      await find.press("Enter");
      await level("project");
      await expect(map.where).toHaveText(MAP_SEED.shop);
      await expect(chosen).toHaveAttribute("data-box", `g-${MAP_SEED.ownGate}`);
      await find.press("Escape");
      await page.keyboard.press("Backspace");
      await level("all");
      await expect(chosen).toHaveAttribute("data-box", shop);
      await find.fill("");
      await find.press("Escape");
      await expect(canvas).toBeFocused();
    });

    await test.step("stored results show with the measure's age, and Check again swaps new counts in with no box or view moved", async () => {
      await doublePress(box(shop));
      await level("project");
      await expect(map.where).toHaveText(MAP_SEED.shop);
      await expect(map.measured).toHaveText(words.nowPanelMapMeasuredNow(), { timeout: 30_000 });
      await expect(box("g-runs-from-a-fresh-copy")).toContainText(m.projectMapGateAtTip());
      await pressKey(canvas, "ArrowRight");
      await page.keyboard.press("+");
      const chosenBefore = await chosen.getAttribute("data-box");
      const view = await viewBox();
      const rects = await everyRect();
      commitOnMain(seed.shopDir, "Add a size filter");
      commitOnMain(seed.shopDir, "Fix the size filter on phones");
      const swaps = await map.watchSwaps();
      await page.keyboard.press("r");
      const twoSince = m.projectMapGateCommitsSince({ count: 2 });
      await expect(box("g-runs-from-a-fresh-copy")).toContainText(twoSince, { timeout: 30_000 });
      await expect(box("g-checks-run-on-every-change")).toContainText(twoSince);
      await expect(map.running).toHaveCount(0);
      // The drawing was replaced, and its place never stood empty meanwhile.
      const seen = await swaps();
      expect(seen.swaps).toBeGreaterThan(0);
      expect(seen.empty).toBe(false);
      expect(await everyRect()).toEqual(rects);
      expect(await viewBox()).toEqual(view);
      await expect(chosen).toHaveAttribute("data-box", chosenBefore ?? "");
      // The results the recheck did not touch read as they did.
      await expect(box("g-runs-from-a-fresh-copy")).toContainText(m.projectMapGatePasses());
    });

    await test.step("a goal the first mate changes swaps in on the open canvas, on the project and the box it was left on", async () => {
      const chosenBefore = await chosen.getAttribute("data-box");
      await ask("project-stages", {
        op: "goal",
        projectId: seed.projects.SHOP,
        stage: "beta",
        words: "A shop the neighbourhood can order from",
      });
      await expect(boardCard(page)).toBeVisible();
      await level("project");
      await expect(map.where).toHaveText(MAP_SEED.shop);
      await expect(box("goal")).toContainText(m.projectMapGoal({ stage: stageOf("beta").name }), {
        timeout: 30_000,
      });
      await expect(drawing).toContainText(m.projectMapGatesToGo({ count: 11 }));
      await expect(chosen).toHaveAttribute("data-box", chosenBefore ?? "");
    });

    await test.step("Enter on a task opens it, and the board comes back on the map where it was", async () => {
      await pressKey(canvas, "0");
      await pointerOn(box("t-shop-ci"));
      await expect(chosen).toHaveAttribute("data-box", "t-shop-ci");
      await expect(read).toContainText(MAP_SEED.ci);
      await expect(read).toContainText(words.nowPanelMapHintTask());
      await pressKey(canvas, "Enter");
      await expect(boardCard(page)).toBeHidden();
      await expect(recordCard(page)).toHaveAttribute("data-task-record", "shop-ci");
      await pressWindowKey(app, "b", ["meta"]);
      await expect(boardCard(page)).toBeVisible();
      await level("project");
      await expect(map.where).toHaveText(MAP_SEED.shop);
      await expect(chosen).toHaveAttribute("data-box", "t-shop-ci");
    });

    await test.step("F gives the card the whole stage and F again its own width", async () => {
      await focusOn(canvas);
      const width = async () => (await boardCard(page).boundingBox())?.width ?? 0;
      const own = await width();
      await page.keyboard.press("f");
      await expect(map.full).toHaveAttribute("aria-pressed", "true");
      await expect.poll(width).toBeGreaterThan(own);
      await expect(canvas).toBeFocused();
      await level("project");
      await page.keyboard.press("f");
      await expect(map.full).toHaveAttribute("aria-pressed", "false");
      await expect.poll(width).toBe(own);
    });

    await test.step("the first mate opens the map on one project and on every project, one Activity line each", async () => {
      await hideBoard(page).click();
      await expect(boardCard(page)).toBeHidden();
      await ask("show-project-map", { project: "NOTE" });
      await expect(boardCard(page)).toBeVisible({ timeout: 30_000 });
      await level("project");
      await expect(map.where).toHaveText(MAP_SEED.notes);
      // Nothing is recorded for it and no task is linked: its stage and gates still draw, not checked.
      await expect(box("now")).toContainText(m.projectMapNowWorking({ stage: alpha1 }));
      await expect(box("now")).toContainText(m.projectMapNotCheckedYet());
      await expect(drawing).toContainText(frameTitle("alpha-1"));
      const gates = drawing.locator('[data-kind="gate"]');
      await expect(gates.first()).toContainText(m.projectMapGateUnchecked());
      await expect(drawing.locator('[data-kind="task"]')).toHaveCount(0);
      await expect(
        feedLine(page, ACTIONS["show-project-map"].done({ name: MAP_SEED.notes })),
      ).toBeVisible();
      await ask("show-project-map", {});
      await level("all");
      // Its words open the first line's too, so the two asks left two lines.
      const lines = feedLine(page, ACTIONS["show-project-map"].done({}));
      await expect(lines).toHaveCount(2);
      // A project the record does not hold is refused: no line, and the board is still on every project.
      await ask("show-project-map", { project: "nowhere" });
      await expect(lines).toHaveCount(2);
      await expect(boardCard(page)).toBeVisible();
      await level("all");
    });

    await test.step("turning Project map off takes the Map view away, and on brings it back", async () => {
      await ask("project-map", { on: false });
      await expect(board().locator("[data-task-board]")).toHaveAttribute(
        "data-board-view",
        "board",
        { timeout: 30_000 },
      );
      await expect(boardViewTab(page, "map")).toHaveCount(0);
      await expect(map.root).toHaveCount(0);
      // Its command says why it cannot run. Search offers a command that cannot run only to words that name it.
      const search = commandSearch(page);
      await pressWindowKey(app, "k", ["meta"]);
      await typeInto(search.field, m.commandPanelNowBoardMap());
      const command = search.row(panelCommandId("now", BOARD_MAP_COMMAND));
      await expect(command).toHaveAttribute("aria-disabled", "true");
      await expect(command.locator("[data-command-refusal]")).toHaveText(words.nowPanelMapOff());
      await page.keyboard.press("Escape");
      await expect(search.dialog).toHaveCount(0);
      // And the first mate's ask is refused: no line is written.
      const shown = feedLine(page, ACTIONS["show-project-map"].done({}));
      const before = await shown.count();
      await ask("show-project-map", {});
      await expect(shown).toHaveCount(before);
      await ask("project-map", { on: true });
      await expect(boardViewTab(page, "map")).toBeVisible({ timeout: 30_000 });
    });
  } finally {
    await launched.close();
  }
});
