import { join } from "node:path";
import { joinHome } from "@core/helper/join";
import { expect, test } from "@playwright/test";
import { scratchDir } from "../helpers/scratchDirs";
import { abilitySwitch, BUILDER, openDevices, selectDevice } from "./deviceFixtures";
import { type LaunchedApp, launchApp } from "./launch";
import { APP_CATALOG_PROMPT_MARKER } from "./mockProvider";
import { promptInput } from "./prompt";

/**
 * FORK-737 part 1: the captain's typed words run the Settings act their click
 * runs. A typed ask that cites its words turns a computer's Can take work off
 * and Activity shows the words on that act; the same ask citing words the
 * record does not hold changes nothing.
 */
const apps: LaunchedApp[] = [];
test.afterEach(async () => {
  for (const app of apps.splice(0).reverse()) await app.close().catch(() => {});
});

async function operations(app: LaunchedApp): Promise<string[]> {
  const board = await app.page.evaluate(() => window.infinitary.tasks.board());
  return board.tasks
    .filter((task) => task.kind === "operation" && task.title.startsWith("On your words"))
    .map((task) => task.title);
}

async function say(app: LaunchedApp, text: string, call: Record<string, unknown>) {
  const input = promptInput(app.page);
  await input.fill(`${text} ${APP_CATALOG_PROMPT_MARKER}${JSON.stringify(call)}`);
  await input.press("Enter");
}

test("a typed ask turns a computer's Can take work off and Activity shows the words; a citation the record lacks changes nothing", async () => {
  test.setTimeout(180_000);
  const home = await launchApp({
    userDataDir: scratchDir("infinitary-words-act-home-"),
    withMockProvider: true,
    env: { INFINITARY_DEVICE_NAME: "MacBook Pro", INFINITARY_JOINS_FROM_ANOTHER_MAC: "1" },
  });
  apps.push(home);
  const root = scratchDir("infinitary-words-act-work-");
  const invite = await home.page.evaluate(() => window.infinitary.devices.invite({ kind: "work" }));
  const joined = await joinHome({
    text: invite.link,
    dataDir: join(root, "work"),
    io: { say: () => {}, ask: async () => "yes" },
    device: { name: "Mac mini", user: BUILDER },
    timeoutMs: 5_000,
  });
  if (!joined.ok) throw new Error(joined.reason);
  const deviceId = joined.grant.deviceId;

  await openDevices(home.page);
  await selectDevice(home.page, deviceId);
  const work = abilitySwitch(home.page, deviceId, "work");
  await expect(work).toHaveAttribute("aria-checked", "true");

  const turnOff = { action: "device-ability", value: { deviceId, ability: "work", on: false } };
  await say(home, "turn off Can take work on the Mac mini", { ...turnOff, from: "no-such-card" });
  await expect(promptInput(home.page)).toHaveValue("", { timeout: 60_000 });
  expect(await operations(home)).toEqual([]);
  await expect(work).toHaveAttribute("aria-checked", "true");

  await say(home, "turn off Can take work on the Mac mini", { ...turnOff, from: "turn" });
  await expect(work).toHaveAttribute("aria-checked", "false", { timeout: 60_000 });
  await expect
    .poll(() => operations(home), { timeout: 60_000 })
    .toEqual([
      expect.stringMatching(/^On your words \(“turn off Can take work on the Mac mini[^”]*”\)/),
    ]);
});
