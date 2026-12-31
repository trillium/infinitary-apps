// A whole call against a voice service that is really running, such as
// Chatsworth: its own speech-to-text hears a recorded sentence from the
// window's microphone, the request reaches the first mate, and its own voice
// reads the answer back into the window (docs/fork_voice-service.md, "The
// check against a running service"). Needs the service's address, a recording
// and the words in it:
// INFINITARY_VOICE_SERVICE_URL=ws://127.0.0.1:<port>/outside
// INFINITARY_VOICE_SERVICE_SPEECH=<a sound file of one spoken sentence>
// INFINITARY_VOICE_SERVICE_WORDS=<that sentence>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import type { CallLive } from "../../src/shared/liveVoice";
import { scratchDir } from "../helpers/scratchDirs";
import { voiceSettled } from "./dictation";
import { launchApp } from "./launch";
import { readSavedData } from "./savedData";
import { SPOKEN_ANSWER, spokenAnswer } from "./scenarios/fork_spokenAnswer";
import { focusOn, pressKey } from "./windowKeys";

const SERVICE = process.env.INFINITARY_VOICE_SERVICE_URL ?? "";
const SPEECH = process.env.INFINITARY_VOICE_SERVICE_SPEECH ?? "";
const WORDS = process.env.INFINITARY_VOICE_SERVICE_WORDS ?? "";

test.setTimeout(300_000);
test.skip(
  !SERVICE || !WORDS || !existsSync(SPEECH),
  "needs a running voice service, a recording of one sentence and its words",
);

/** One thing the home passed to the window during the call, without the sound itself. */
type Passed = {
  at: number;
  kind: string;
  who?: string;
  text?: string;
  state?: string;
  bytes?: number;
};
type Watched = { passed: Passed[]; played: number };

/** Keeps what the home passes to the window on a call, and counts the pieces of speech the window plays. */
async function watchCall(page: Page): Promise<void> {
  await page.evaluate(() => {
    const watched: Watched = { passed: [], played: 0 };
    Object.assign(window, { watchedCall: watched });
    const from = performance.now();
    window.infinitary.voice.onCall((live: CallLive) => {
      const at = Math.round(performance.now() - from);
      if (live.kind === "words")
        watched.passed.push({ at, kind: live.kind, who: live.who, text: live.text });
      else if (live.kind === "state")
        watched.passed.push({ at, kind: live.kind, state: live.state });
      else if (live.kind === "audio")
        watched.passed.push({ at, kind: live.kind, bytes: atob(live.pcm).length });
      else watched.passed.push({ at, kind: live.kind });
    });
    const play = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...when) {
      if (this.buffer?.getChannelData(0).some((sample) => sample !== 0)) watched.played++;
      return play.apply(this, when);
    };
  });
}
const watched = (page: Page) =>
  page.evaluate(() => (window as unknown as { watchedCall: Watched }).watchedCall);

/**
 * A stand-in microphone that plays the recording once, from the moment the
 * call opens it, then stays quiet. Chromium's own stand-in microphone can
 * play a file too, but its sound service's sandbox refuses to read one.
 */
async function playAsMicrophone(page: Page, recording: string): Promise<void> {
  await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const context = new AudioContext();
    const sound = await context.decodeAudioData(bytes.buffer);
    navigator.mediaDevices.getUserMedia = async () => {
      const microphone = context.createMediaStreamDestination();
      const source = context.createBufferSource();
      source.buffer = sound;
      source.connect(microphone);
      await context.resume();
      source.start();
      return microphone.stream;
    };
  }, readFileSync(recording).toString("base64"));
}

/** Words alone, as a service's own spelling and punctuation leave them comparable. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const wordsOf = (passed: Passed[], who: string) =>
  passed.filter((each) => each.kind === "words" && each.who === who).map((each) => each.text ?? "");

const spokenMessages = (userDataDir: string) =>
  readSavedData(
    userDataDir,
    (db) =>
      db.prepare("SELECT text FROM captain_asks WHERE spoken = 1 ORDER BY at").all() as {
        text: string;
      }[],
  );

test("a running voice service hears the window's microphone, asks the first mate and reads the answer back", async () => {
  const userDataDir = scratchDir("infinitary-voice-service-live-");
  const launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    scenarios: [spokenAnswer],
  });
  try {
    const { page } = launched;
    await voiceSettled(page);
    await watchCall(page);
    await playAsMicrophone(page, SPEECH);
    await page.evaluate(
      (address) => window.infinitary.voiceService.set({ on: true, address, filter: "service" }),
      SERVICE,
    );
    const box = page.locator("[data-prompt-dock]");
    const call = box.getByRole("button", { name: m.uiCallStart() });
    const row = box.locator("[data-call-row]");

    await test.step("the call opens at the service", async () => {
      await focusOn(call);
      await pressKey(call, "Enter");
      await expect(row).toHaveAttribute("data-call-row", "live", { timeout: 40_000 });
    });

    await test.step("the service hears the sentence, and it reaches the first mate as a spoken message", async () => {
      await expect
        .poll(async () => wordsOf((await watched(page)).passed, "captain").map(plain), {
          timeout: 90_000,
        })
        .toContainEqual(expect.stringContaining(plain(WORDS)));
      await expect
        .poll(() => spokenMessages(userDataDir).map((message) => plain(message.text)), {
          timeout: 60_000,
        })
        .toEqual([expect.stringContaining(plain(WORDS))]);
    });

    await test.step("the service reads the first mate's answer out, and the window plays it", async () => {
      await expect
        .poll(async () => wordsOf((await watched(page)).passed, "first-mate").map(plain), {
          timeout: 120_000,
        })
        .toContainEqual(expect.stringContaining(plain(SPOKEN_ANSWER)));
      // The words come as the service starts to read, and its sound after them:
      // more than a second of it, 24 kHz 16-bit mono.
      await expect
        .poll(
          async () =>
            (await watched(page)).passed.reduce((bytes, each) => bytes + (each.bytes ?? 0), 0),
          { timeout: 60_000 },
        )
        .toBeGreaterThan(48_000);
      await expect.poll(async () => (await watched(page)).played).toBeGreaterThan(0);
    });

    await test.step("End in the window ends the call", async () => {
      const end = row.locator("[data-call-end]");
      await focusOn(end);
      await pressKey(end, "Enter");
      await expect(row).toHaveCount(0);
    });

    const { passed, played } = await watched(page);
    const kept = test.info().outputPath("evidence/voice-service-live.json");
    mkdirSync(dirname(kept), { recursive: true });
    const record = {
      service: SERVICE,
      words: WORDS,
      spoken: spokenMessages(userDataDir),
      answer: SPOKEN_ANSWER,
      played,
      passed,
    };
    writeFileSync(kept, `${JSON.stringify(record, null, 2)}\n`);
  } finally {
    await launched.close();
  }
});
