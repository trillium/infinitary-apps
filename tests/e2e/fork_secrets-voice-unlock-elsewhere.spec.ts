import { expect, test } from "@playwright/test";
import { VoiceStandIn } from "../../src/core/call/voiceStandIn";
import { cardActRefusedResult, cardArmedResult } from "../../src/core/prompts/liveVoiceCall";
import { SECRET_BRING_CARD_WORDS } from "../../src/shared/secretBring";
import { seedGrokVoicePicked } from "../helpers/liveVoiceHome";
import { scratchDir } from "../helpers/scratchDirs";
import type { LaunchedApp } from "./launch";
import { launchSecrets, type SecretsJourneyGlobal } from "./secretsHarness";
import { shownCard } from "./stack";

/**
 * FORK-2026 (the fork's own gap, FORK-1989's guard reaching a call): a call
 * started from a paired computer's window let the voice press Unlock on a
 * Secrets bring card, which ran the store's prompt on the home's screen,
 * where nobody answers it. The promised result: that call's voice says the
 * button is left to the first mate's computer and runs no prompt, as a phone
 * call does; a call from the home's own window still unlocks after the
 * captain's spoken yes.
 * - Data: the home's disposable custody, locked, behind a stand-in prompt that
 *   holds every custody call; one bring from an invented tool; the voice is a
 *   stand-in for xAI's realtime address, so this shows what the app does with
 *   each press, never whether a real voice picks it.
 * - Completion signal: the voice's result for the press and the prompt count.
 * - Shared resources: none; each app has its own data folder and HOME.
 */

const HOME_NAME = "Studio";
const WINDOW_NAME = "Laptop";
const TASK = { id: "voice-unlock-task", title: "Move the staging keys" };
const TOOL = "Automic Vault";
const TITLE = SECRET_BRING_CARD_WORDS.title(1, TOOL);
const CARD_ID = `card-secrets-bring-${TASK.id}-staging`;

const journey = (launched: LaunchedApp) =>
  launched.app.evaluate(() => {
    const fixture = (globalThis as SecretsJourneyGlobal).secretsJourney;
    return { prompts: fixture.prompts, waiting: fixture.answerPrompt !== undefined };
  });

const resultOf = (voice: VoiceStandIn, callId: string) =>
  voice.received.flatMap((message) => {
    const item = message.item as { type?: string; call_id?: string; output?: string } | undefined;
    return message.type === "conversation.item.create" &&
      item?.type === "function_call_output" &&
      item.call_id === callId
      ? [item.output ?? ""]
      : [];
  })[0];

const versionTold = (voice: VoiceStandIn) =>
  /Version: (\S+)\. /.exec(voice.instructions() ?? "")?.[1] ?? "";

/** The id the voice is told for the Unlock button, and how the note holds it. */
const unlockOf = (voice: VoiceStandIn) =>
  /(\S+) "Unlock" \(([^)]*)\)/.exec(voice.instructions() ?? "");

let launched: LaunchedApp[] = [];
let voice: VoiceStandIn | undefined;
test.afterEach(async () => {
  for (const one of launched.reverse()) {
    await one.app
      .evaluate(() => (globalThis as SecretsJourneyGlobal).secretsJourney.answerPrompt?.(false))
      .catch(() => undefined);
    await one.close();
  }
  launched = [];
  await voice?.stop();
  voice = undefined;
});

async function startHome(): Promise<LaunchedApp> {
  voice = new VoiceStandIn();
  const url = await voice.start();
  const userDataDir = scratchDir("fork-voice-unlock-");
  seedGrokVoicePicked(userDataDir);
  const home = await launchSecrets({
    userDataDir,
    prompt: true,
    lockedCustody: true,
    env: { INFINITARY_DEVICE_NAME: HOME_NAME, INFINITARY_LIVE_VOICE_GROK_URL: url },
  });
  launched.push(home);
  await home.app.evaluate(
    (_electron, { task, tool }) =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async ({ services }) => {
        services.tasks.create({ ...task, prompt: task.title, repoId: null });
        return services.secretBrings.commandFor(task.id).bring({
          id: "staging",
          reason: "Move the staging keys out of Automic Vault",
          from: {
            tool,
            source: { run: ["/usr/bin/env"] },
            reads: "env0",
            secrets: [{ name: "TOKEN", place: "Staging" }],
          },
        });
      }),
    { task: TASK, tool: TOOL },
  );
  await expect(shownCard(home.page, TITLE)).toBeVisible({ timeout: 30_000 });
  return home;
}

/** The voice presses Unlock once and waits for the app's answer to that press. */
async function pressUnlock(voice: VoiceStandIn) {
  const press = voice.press("card.press", undefined, {
    button: unlockOf(voice)?.[1] ?? "",
    version: versionTold(voice),
  });
  await expect.poll(() => resultOf(voice, press)).toBeDefined();
  return press;
}

test("a call from a paired computer's window leaves Unlock to the first mate's computer; the home's own call unlocks after a spoken yes", async () => {
  test.setTimeout(300_000);
  const home = await startHome();
  const talk = voice as VoiceStandIn;
  let win: LaunchedApp | undefined;
  let pairedCall = "";

  await test.step("the paired window's call: the voice's press is refused as left to the computer and no prompt runs", async () => {
    const invite = await home.page.evaluate(() =>
      window.infinitary.devices.invite({ kind: "mac" }),
    );
    win = await launchSecrets({ env: { INFINITARY_DEVICE_NAME: WINDOW_NAME } });
    launched.push(win);
    await win.page.evaluate((link) => {
      void window.infinitary.devices.join(link);
    }, invite.link);
    await expect(win.page.locator("[data-remote-control]")).toHaveAttribute(
      "data-remote-control",
      "in-reach",
      { timeout: 30_000 },
    );
    await expect(shownCard(win.page, TITLE)).toBeVisible({ timeout: 30_000 });
    const started = await win.page.evaluate(
      (cardId) => window.infinitary.voice.callStart({ cardId }),
      CARD_ID,
    );
    expect(started).toMatchObject({ started: true });
    pairedCall = (started as { callId: string }).callId;
    await expect.poll(() => talk.instructions()).toContain("Version: ");
    expect(unlockOf(talk)?.[2]).toContain("stays the captain's click");
    const press = await pressUnlock(talk);
    expect(resultOf(talk, press)).toBe(
      cardActRefusedResult(
        '"Unlock" is left to the first mate\'s computer; the captain does it there, not from this window',
      ),
    );
    expect(await journey(home)).toEqual({ prompts: 0, waiting: false });
  });

  await test.step("the home's own window's call: the voice arms Unlock, and the captain's yes runs the prompt", async () => {
    // One stand-in voice answers one call at a time.
    await win?.page.evaluate((callId) => window.infinitary.voice.callEnd(callId), pairedCall);
    const started = await home.page.evaluate(
      (cardId) => window.infinitary.voice.callStart({ cardId }),
      CARD_ID,
    );
    expect(started).toMatchObject({ started: true });
    await expect.poll(() => unlockOf(talk)?.[2]).toContain("needs the captain's yes");
    const button = unlockOf(talk)?.[1] ?? "";
    const version = versionTold(talk);
    const press = talk.press("card.press", undefined, { button, version });
    await expect.poll(() => resultOf(talk, press)).toBe(cardArmedResult("Unlock", TITLE));
    await expect.poll(() => talk.received.some((m) => m.type === "response.create")).toBe(true);
    talk.takesTurn("turn-yes");
    talk.hears("Yes.", "turn-yes");
    talk.press("card.confirm", undefined, { button, version });
    await expect.poll(() => journey(home)).toEqual({ prompts: 1, waiting: true });
  });
});
