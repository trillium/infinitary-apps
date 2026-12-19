import { join } from "node:path";
import { joinHome } from "@core/helper/join";
import { expect, test } from "@playwright/test";
import { scratchDir } from "../helpers/scratchDirs";
import { abilitySwitch, BUILDER, openDevices, selectDevice } from "./deviceFixtures";
import { askFirstmate } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { APP_CATALOG_PROMPT_MARKER, MOCK_FM_DONE_TEXT, SPAWN_PROMPT_MARKER } from "./mockProvider";
import { promptInput } from "./prompt";
import {
  CREWMATE_QUOTE_MARKER,
  type CrewmateQuoteSeen,
  crewmateQuote,
} from "./scenarios/crewmateQuote";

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
  const lines = await app.page.evaluate(() => window.infinitary.feed.recent());
  return lines.map((line) => line.text).filter((text) => text.includes("On your words"));
}

async function say(app: LaunchedApp, text: string, call: Record<string, unknown>) {
  // Waits for the whole answer so the next typed ask is not sent into a busy turn.
  await askFirstmate(app.page, `${text} ${APP_CATALOG_PROMPT_MARKER}${JSON.stringify(call)}`, 90_000);
}

// Settings opens over the message box, so a person closes it before typing
// and opens it again to read the switch.
async function showSwitch(app: LaunchedApp, deviceId: string) {
  await openDevices(app.page);
  await selectDevice(app.page, deviceId);
  return abilitySwitch(app.page, deviceId, "work");
}

async function joinComputer(home: LaunchedApp): Promise<string> {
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
  return joined.grant.deviceId;
}

test("a typed ask turns a computer's Can take work off and Activity shows the words; a citation the record lacks changes nothing", async () => {
  test.setTimeout(180_000);
  const home = await launchApp({
    userDataDir: scratchDir("infinitary-words-act-home-"),
    withMockProvider: true,
    env: { INFINITARY_DEVICE_NAME: "MacBook Pro", INFINITARY_JOINS_FROM_ANOTHER_MAC: "1" },
  });
  apps.push(home);
  const deviceId = await joinComputer(home);

  await expect(await showSwitch(home, deviceId)).toHaveAttribute("aria-checked", "true");
  await home.page.keyboard.press("Escape");

  const turnOff = { action: "device-ability", value: { deviceId, ability: "work", on: false } };
  await say(home, "turn off Can take work on the Mac mini", { ...turnOff, from: "no-such-card" });
  await expect
    .poll(
      async () => {
        const turn = await home.page.evaluate(() => window.infinitary.conversation.lastTurn());
        return turn?.reply?.text === MOCK_FM_DONE_TEXT;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  expect(await operations(home)).toEqual([]);
  await expect(await showSwitch(home, deviceId)).toHaveAttribute("aria-checked", "true");
  await home.page.keyboard.press("Escape");

  await say(home, "turn off Can take work on the Mac mini", { ...turnOff, from: "turn" });
  await expect
    .poll(
      async () => {
        const list = await home.page.evaluate(() => window.infinitary.devices.list());
        return list.find((device) => device.id === deviceId)?.abilities?.work.on;
      },
      { timeout: 60_000 },
    )
    .toBe(false);
  await expect(await showSwitch(home, deviceId)).toHaveAttribute("aria-checked", "false");
  await home.page.keyboard.press("Escape");
  await expect
    .poll(() => operations(home), { timeout: 60_000 })
    .toEqual([
      expect.stringMatching(
        /On your words \(“turn off Can take work on the Mac mini[^”]*”, from [^)]+\): .*Was .*, now /,
      ),
    ]);
});

test("a crewmate's report quoting the captain is refused, and the computer keeps its switch", async () => {
  test.setTimeout(180_000);
  const seen: CrewmateQuoteSeen = { results: [] };
  const target = { deviceId: "" };
  const home = await launchApp({
    userDataDir: scratchDir("infinitary-words-quote-home-"),
    withMockProvider: true,
    scenarios: [crewmateQuote(seen, target)],
    env: { INFINITARY_DEVICE_NAME: "MacBook Pro", INFINITARY_JOINS_FROM_ANOTHER_MAC: "1" },
  });
  apps.push(home);
  target.deviceId = await joinComputer(home);
  await expect(await showSwitch(home, target.deviceId)).toHaveAttribute("aria-checked", "true");
  await home.page.keyboard.press("Escape");

  await askFirstmate(home.page, `${SPAWN_PROMPT_MARKER} ${CREWMATE_QUOTE_MARKER}`);
  await expect.poll(() => seen.results.length, { timeout: 60_000 }).toBeGreaterThan(0);
  expect(seen.results.join("\n")).toContain(
    "Words refused: nothing ran. This turn carries no words the captain typed.",
  );
  expect(await operations(home)).toEqual([]);
  await expect(await showSwitch(home, target.deviceId)).toHaveAttribute("aria-checked", "true");
});
