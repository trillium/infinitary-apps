import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { voiceSettled } from "./dictation";
import { VoiceServiceStandIn } from "./fork_voiceServiceStandIn";
import { bubbleWords, mateBubble, yourBubble } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { readInMain } from "./mainProcess";
import { regionShot } from "./pictures";
import { promptInput } from "./prompt";
import { readSavedData } from "./savedData";
import { CALL_ANSWER_REPLY, CALL_REQUEST, callAnswer } from "./scenarios/callAnswer";
import { MAC_ONLY_TAG } from "./tags";
import { focusOn, pressKey, typeInto } from "./windowKeys";

/**
 * The connection to a voice service of the person's own lives in the app
 * (docs/fork_voice-service.md). With Calls use my own voice service turned
 * on in Settings by keyboard, the Call button opens a call at the service's
 * address: the microphone's sound goes to it, the words it heard and said
 * show in the window, a request it makes reaches the first mate as a spoken
 * message, the first mate's answer returns to it, and the speech it sends
 * plays in the window.
 *
 * The service is a stand-in on this computer and the first mate's model is
 * the scripted one, so this shows what the app sends and does over a real
 * socket, never what a real service hears or a real model answers. The
 * microphone is Chromium's fake device.
 */

let launched: LaunchedApp | undefined;
let service: VoiceServiceStandIn | undefined;

test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
  await service?.stop();
  service = undefined;
});

type Watched = { asked: MediaStreamConstraints[]; played: number; stopped: number };

/** Keeps what each microphone was opened with, and counts the pieces of speech the window plays and stops. */
async function watchSound(page: Page): Promise<void> {
  await page.evaluate(() => {
    const watched: Watched = { asked: [], played: 0, stopped: 0 };
    Object.assign(window, { watchedSound: watched });
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (constraints) => {
      if (constraints) watched.asked.push(constraints);
      return open(constraints);
    };
    const play = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...when) {
      if (this.buffer?.getChannelData(0).some((sample) => sample !== 0)) watched.played++;
      return play.apply(this, when);
    };
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function (...when) {
      watched.stopped++;
      return stop.apply(this, when);
    };
  });
}
const watched = (page: Page) =>
  page.evaluate(() => (window as unknown as { watchedSound: Watched }).watchedSound);

const savedService = (userDataDir: string): unknown =>
  JSON.parse(readFileSync(join(userDataDir, "fork_voice-service.json"), "utf8"));

const spokenMessages = (userDataDir: string) =>
  readSavedData(
    userDataDir,
    (db) =>
      db.prepare("SELECT text FROM captain_asks WHERE spoken = 1 ORDER BY at").all() as {
        text: string;
      }[],
  );

const HEARD = "Good morning.";
const SAID = "Good morning to you.";
const LONG_SECONDS = 8;

test("a call through the person's own voice service: turned on by keyboard, its requests reach the first mate and its speech plays", async () => {
  test.setTimeout(180_000);
  service = new VoiceServiceStandIn();
  const voice = service;
  // As a service that listens for mouth sounds asks: the microphone as it is.
  voice.filter = false;
  const address = await voice.start();
  const userDataDir = scratchDir("infinitary-voice-service-call-");
  launched = await launchApp({ userDataDir, withMockProvider: true, scenarios: [callAnswer] });
  const { page, mockProvider } = launched;
  await voiceSettled(page);
  await watchSound(page);
  const box = page.locator("[data-prompt-dock]");
  const call = box.getByRole("button", { name: m.uiCallStart() });
  const row = box.locator("[data-call-row]");
  const setting = page.locator('[data-setting="voice-service"]');

  await test.step("with the setting off and no voice picked, Call opens Settings at Live voice and reaches no service", async () => {
    await focusOn(call);
    await pressKey(call, "Enter");
    await expect(setting).toBeVisible();
    await expect(setting.getByRole("switch", { name: m.forkVoiceServiceTitle() })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(voice.urls).toEqual([]);
  });

  await test.step("the address is typed and the switch turned on by keyboard, and the home keeps both", async () => {
    const field = setting.getByRole("textbox", { name: m.forkVoiceServiceAddress() });
    await focusOn(field);
    await typeInto(field, address);
    await pressKey(field, "Enter");
    const toggle = setting.getByRole("switch", { name: m.forkVoiceServiceTitle() });
    await focusOn(toggle);
    await pressKey(toggle, "Enter");
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    // The switch draws faint while its change is being kept.
    await expect(toggle).toBeEnabled();
    await expect
      .poll(() => savedService(userDataDir))
      .toEqual({ on: true, address, filter: "service" });
    await regionShot(setting, test.info().outputPath("evidence/voice-service-on.png"));
  });

  await test.step("Call opens a call at the service, which gets the call's setup and the microphone's sound as it asked for it", async () => {
    await pressKey(page.locator("body"), "Escape");
    await expect(promptInput(page)).toBeVisible();
    await focusOn(call);
    await pressKey(call, "Enter");
    await expect(row).toHaveAttribute("data-call-row", "live");
    expect(voice.urls).toEqual(["/outside"]);
    expect(voice.sent("start")).toEqual([
      { type: "start", version: 1, instructions: expect.any(String), tools: expect.any(Array) },
    ]);
    await expect
      .poll(async () => (await watched(page)).asked[0]?.audio)
      .toMatchObject({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    await expect.poll(() => voice.soundBytes).toBeGreaterThan(0);
  });

  await test.step("the words the service heard and said show in the window, and its speech plays", async () => {
    voice.hears(HEARD);
    await expect(bubbleWords(yourBubble(page))).toHaveText(HEARD);
    const before = (await watched(page)).played;
    voice.says(SAID);
    await expect(bubbleWords(mateBubble(page))).toHaveText(SAID);
    await expect.poll(async () => (await watched(page)).played).toBeGreaterThan(before);
  });

  let request = "";
  await test.step("a request from the service reaches the first mate as a spoken message, and waits for its answer", async () => {
    voice.hears(`${CALL_REQUEST}, please.`);
    request = voice.asks(CALL_REQUEST);
    await expect(bubbleWords(yourBubble(page))).toHaveText(CALL_REQUEST);
    await expect(yourBubble(page).getByRole("img", { name: m.uiCallSpoken() })).toBeVisible();
    await expect
      .poll(() => spokenMessages(userDataDir), { timeout: 30_000 })
      .toEqual([{ text: CALL_REQUEST }]);
    await expect.poll(() => mockProvider?.heldThreadAnswers(), { timeout: 45_000 }).toBe(1);
    expect(voice.sent("result")).toEqual([]);
  });

  await test.step("the first mate's answer returns to the service as that request's result, to be spoken", async () => {
    mockProvider?.releaseThreadAnswer();
    await expect
      .poll(() => voice.sent("result"), { timeout: 45_000 })
      .toEqual([
        { type: "result", id: request, text: CALL_ANSWER_REPLY, speak: true, outcome: "answered" },
      ]);
    await expect(bubbleWords(mateBubble(page))).toHaveText(CALL_ANSWER_REPLY, { timeout: 45_000 });
  });

  await test.step("the service reads the answer out, and its cut stops what is still playing", async () => {
    const before = await watched(page);
    voice.says(CALL_ANSWER_REPLY, LONG_SECONDS);
    await expect.poll(async () => (await watched(page)).played).toBeGreaterThan(before.played);
    voice.cuts();
    await expect.poll(async () => (await watched(page)).stopped).toBeGreaterThan(before.stopped);
    await expect(row).toHaveAttribute("data-call-row", "live");
  });

  await test.step("a hang-up at the service ends the call with no line about a dropped call", async () => {
    voice.ends();
    await expect(row).toHaveCount(0);
    await expect(page.locator("[data-call-notice]")).toHaveCount(0);
    await expect.poll(() => voice.closes).toBe(1);
  });

  await test.step("End in the window closes the call at the service", async () => {
    await focusOn(call);
    await pressKey(call, "Enter");
    await expect(row).toHaveAttribute("data-call-row", "live");
    expect(voice.urls).toEqual(["/outside", "/outside"]);
    const end = row.locator("[data-call-end]");
    await focusOn(end);
    await pressKey(end, "Enter");
    await expect(row).toHaveCount(0);
    await expect.poll(() => voice.closes).toBe(2);
  });

  await test.step("with the service gone, Call says the call could not start and leaves none running", async () => {
    await voice.stop();
    await focusOn(call);
    await pressKey(call, "Enter");
    const notice = page.locator('[data-call-notice="not-started"]');
    await expect(notice).toContainText(m.shellCallNotStarted());
    await expect(row).toHaveCount(0);
    await regionShot(notice, test.info().outputPath("evidence/voice-service-gone.png"));
  });
});

/** 16 kHz 16-bit mono, as the microphone's sound goes to the service. */
const SECOND_OF_MICROPHONE = 32_000;

// A minimized window slows only its page's timers, and neither the capture
// nor the playback of a call runs on them, so a call goes on with the window
// in the Dock. Playwright holds a page it drives as shown, so this case
// reaches the minimized window and not those slowed timers.
test("a call through the person's own voice service goes on while the window is minimized", {
  tag: MAC_ONLY_TAG,
}, async () => {
  // The Linux journeys' virtual display has no window manager, so nothing minimizes a window there.
  test.skip(process.platform !== "darwin", "only a Mac's window minimizes in a journey");
  test.setTimeout(120_000);
  service = new VoiceServiceStandIn();
  const voice = service;
  const address = await voice.start();
  launched = await launchApp({
    userDataDir: scratchDir("infinitary-voice-service-minimized-"),
    withMockProvider: true,
  });
  const { app, page } = launched;
  await voiceSettled(page);
  await watchSound(page);
  await page.evaluate(
    (address) => window.infinitary.voiceService.set({ on: true, address, filter: "service" }),
    address,
  );
  const box = page.locator("[data-prompt-dock]");
  const call = box.getByRole("button", { name: m.uiCallStart() });
  const row = box.locator("[data-call-row]");
  const minimized = () =>
    readInMain(() =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMinimized()),
    );
  await focusOn(call);
  await pressKey(call, "Enter");
  await expect(row).toHaveAttribute("data-call-row", "live");
  await expect.poll(() => voice.soundBytes).toBeGreaterThan(0);

  await test.step("minimized, the service still gets the microphone's sound and its speech still plays", async () => {
    await readInMain(() =>
      app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0];
        win?.showInactive();
        win?.minimize();
      }),
    );
    await expect.poll(minimized).toBe(true);
    const heard = voice.soundBytes;
    await expect
      .poll(() => voice.soundBytes - heard, { timeout: 30_000 })
      .toBeGreaterThan(3 * SECOND_OF_MICROPHONE);
    const before = (await watched(page)).played;
    voice.says(SAID);
    await expect.poll(async () => (await watched(page)).played).toBeGreaterThan(before);
    expect(await minimized()).toBe(true);
    expect(voice.closes).toBe(0);
  });

  await test.step("restored, the call's row is still there and End closes the call at the service", async () => {
    await readInMain(() =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.restore()),
    );
    await expect.poll(minimized).toBe(false);
    await expect(row).toHaveAttribute("data-call-row", "live");
    await expect(bubbleWords(mateBubble(page))).toHaveText(SAID);
    const end = row.locator("[data-call-end]");
    await focusOn(end);
    await pressKey(end, "Enter");
    await expect(row).toHaveCount(0);
    await expect.poll(() => voice.closes).toBe(1);
  });
});
