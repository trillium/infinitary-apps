import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import * as m from "../../src/shared/i18n/messages.generated";
import type { TrailRecord } from "../../src/shared/interactionTrail";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { showCard, shownCard } from "./stack";
import { runFromSearch } from "./windowKeys";

/**
 * The captain's build request for an interaction trail, the one a "Show the
 * card" press that did nothing on a Mac controlling another Mac's first mate
 * asked for: a press on a view is kept with the control, its card and what
 * the window showed (items 1 and 7), each request it started is kept on the
 * window, the app and the first mate's computer under one id (items 2, 3
 * and 5), every record names both computers' versions (item 6), and one
 * command writes the last minutes of both sides to Downloads (item 8). The
 * data: the first mate's computer with a task and its card, and a second
 * app joined to it as a view, both on this Mac with their own data. The
 * completion signal is the exported file.
 */

const TASK = "harbour";
const CARD = "name";
const CARD_TITLE = "Name the harbour";

function seedHome(dir: string) {
  const db = openDatabase(dir);
  seedTask(new TaskService({ db, strict: true }), {
    id: TASK,
    title: "Chart the harbour",
    status: "queued",
    startPolicy: "on-request",
  });
  new CardStore(db).upsert({
    id: CARD,
    taskId: TASK,
    author: "firstmate",
    priority: 50,
    meta: "harbour",
    status: "ready",
    createdAt: Date.now(),
    title: CARD_TITLE,
    body: "<p>Two names fit.</p>",
    actions: [
      { id: "north", label: "North Basin" },
      { id: "south", label: "South Basin", default: true },
    ],
  });
  db.close();
}

const shownIds = (page: Page) =>
  page.evaluate(async () => (await window.infinitary.cards.list()).map((card) => card.id));

test("a press on a Mac that controls the first mate is kept on both computers under one id, and one command exports it", async () => {
  test.setTimeout(120_000);
  const homeDir = scratchDir("infinitary-trail-home-");
  seedHome(homeDir);
  const pro = await launchApp({
    userDataDir: homeDir,
    env: { INFINITARY_DEVICE_NAME: "MacBook Pro" },
  });
  let air: LaunchedApp | undefined;
  try {
    const invite = await pro.page.evaluate(() => window.infinitary.devices.invite({ kind: "mac" }));
    air = await launchApp({ env: { INFINITARY_DEVICE_NAME: "MacBook Air" } });
    const { app, page } = air;
    // Joining starts the window over as the other Mac's, so the call is not awaited in it.
    await page.evaluate((link) => {
      void window.infinitary.devices.join(link);
    }, invite.link);
    await expect(page.locator("[data-remote-control]")).toHaveAttribute(
      "data-remote-control",
      "in-reach",
    );
    // Stand in only for the system's box: the app still writes the file and words it.
    await app.evaluate(({ dialog }) => {
      const said: string[] = [];
      Reflect.set(globalThis, "trailBoxes", said);
      dialog.showMessageBox = (async (...args: unknown[]) => {
        said.push((args.at(-1) as { message: string }).message);
        return { response: 0, checkboxChecked: false };
      }) as typeof dialog.showMessageBox;
    });

    await showCard(page, CARD_TITLE);
    await shownCard(page, CARD_TITLE).getByRole("button", { name: "South Basin" }).click();
    await expect.poll(() => shownIds(pro.page)).not.toContain(CARD);
    // The window writes a press's outcome once the press's settle window has closed
    // (`TRAIL_SETTLE_MS`), and the first mate's computer can answer the press sooner.
    await expect.poll(() => page.evaluate(() => window.infinitary.trail.pressing())).toBeNull();

    await runFromSearch(app, page, "trail.export");
    let said: string[] = [];
    await expect
      .poll(async () => {
        said = await app.evaluate((): string[] => Reflect.get(globalThis, "trailBoxes"));
        return said.length;
      })
      .toBe(1);
    const name = /infinitary-trail-[\d-]+\.json/.exec(said[0] ?? "")?.[0] ?? "";
    expect(said[0]).toBe(m.dialogTrailSaved({ name }));
    const downloads = await app.evaluate(({ app: electron }) => electron.getPath("downloads"));
    // The run keeps the exported file beside its results, as a person would attach it.
    mkdirSync(test.info().outputPath("evidence"), { recursive: true });
    copyFileSync(join(downloads, name), test.info().outputPath("evidence", name));
    const file = JSON.parse(readFileSync(join(downloads, name), "utf8")) as {
      format: string;
      homeMissing?: string;
      records: TrailRecord[];
    };
    expect(file.format).toBe("infinitary-interaction-trail");
    expect(file.homeMissing).toBeUndefined();

    await test.step("the press names its control, its card and what the window showed", async () => {
      const press = file.records.find(
        (record) => record.kind === "interaction" && record.card === CARD,
      );
      expect(press).toMatchObject({
        side: "window",
        via: "press",
        element: expect.stringMatching(/^button/),
        state: { view: "home", shown: CARD, target: "in-window" },
      });
    });

    await test.step("its request is kept on the window, the app and the first mate's computer under its id", async () => {
      const press = file.records.find(
        (record) => record.kind === "interaction" && record.card === CARD,
      );
      const ofPress = file.records.filter((record) => "id" in record && record.id === press?.id);
      const asked = ofPress
        .filter((record) => record.kind === "handler" && record.action === "inf:cards:act")
        .map((record) => record.side);
      expect(asked.sort()).toEqual(["app", "home", "window"]);
      expect(
        ofPress
          .filter((record) => record.kind === "outcome")
          .map((record) => [record.side, record.kind === "outcome" && record.result]),
      ).toEqual(
        expect.arrayContaining([
          ["home", "success"],
          ["app", "success"],
          ["window", "success"],
        ]),
      );
      expect(ofPress.find((record) => record.kind === "snapshot")).toMatchObject({
        side: "app",
        target: { card: CARD, task: TASK },
        home: { card: "present", task: "present" },
      });
    });

    await test.step("every record names this copy and the first mate's version as that computer says it", async () => {
      const home = file.records.find((record) => record.side === "home");
      const own = file.records.find(
        (record) => record.kind === "interaction" && record.card === CARD,
      );
      expect(home?.env.controlled).toMatchObject({ app: home?.env.app });
      expect(own?.env.controlled).toEqual(home?.env.controlled);
      // Linux names its system's version as its kernel's release, "kernel 6.8.0-1018-aws".
      expect(own?.env.os).toMatch(
        new RegExp(`^${process.platform} (kernel )?\\S+ ${process.arch}$`),
      );
    });
  } finally {
    await air?.close();
    await pro.close();
  }
});
