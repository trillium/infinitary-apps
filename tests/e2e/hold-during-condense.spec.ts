import { expect, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import type { CondenseStub } from "./condenseStub";
import {
  carried,
  launchOnStub,
  send,
  startCondense,
  startCondenseStub,
  type,
} from "./condenseStub";
import { conversation } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { stageAtRest } from "./stack";

/**
 * Messages sent while the first mate condenses (docs/inbox.md, "Held during a
 * condense"). The captain's words, FORK-1158: "queue new messages while the
 * conversation is full". A real Pi session on a small custom model folds, and
 * the stub holds its summary open, so the condense lasts as long as the
 * journey needs.
 */

const WORDS = [
  "Start the Talon nightly log runbook",
  "Start the Match Royale plan",
  "Check the review queue",
  "Tell me what is left on the runbook card",
];

let stub: CondenseStub;
let launched: LaunchedApp | undefined;

test.beforeEach(async () => {
  stub = await startCondenseStub();
  launched = await launchOnStub(stub);
});

test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
  await stub.close();
});

const arrived = () => carried(stub, WORDS).times;

test("messages sent during a condense wait, then arrive together, once each and in order", async () => {
  const { page } = launched as LaunchedApp;
  await startCondense(page, stub);
  const before = stub.requests.length;
  for (const words of WORDS) await type(page, words);
  await expect(conversation(page)).toBeVisible();
  await stageAtRest(page);
  await page.screenshot({ path: test.info().outputPath("during-condense.png") });
  await expect(
    conversation(page).getByText(m.shellLastTurnWaitingFold(), { exact: true }),
  ).toHaveCount(WORDS.length);
  expect(stub.requests.length, "nothing reaches the model during the condense").toBe(before);

  stub.release();
  await expect.poll(arrived, { timeout: 30_000 }).toEqual([1, 1, 1, 1]);
  expect(carried(stub, WORDS)).toMatchObject({ messages: 1, order: WORDS, contexts: 1 });
  await expect(
    conversation(page).getByText(m.shellLastTurnWaitingFold(), { exact: true }),
  ).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("after-condense.png") });
});

test("a waiting message is taken back, though newer ones followed it", async () => {
  const { page } = launched as LaunchedApp;
  await startCondense(page, stub);
  for (const words of WORDS.slice(0, 3)) await type(page, words);
  const reverts = conversation(page).getByRole("button", {
    name: m.shellLastTurnRevertWaiting(),
    exact: true,
  });
  await expect(reverts).toHaveCount(3);
  await reverts.nth(1).click();
  await expect(reverts).toHaveCount(2);
  await page.screenshot({ path: test.info().outputPath("taken-back.png") });

  stub.release();
  await expect.poll(() => arrived().slice(0, 3), { timeout: 30_000 }).toEqual([1, 0, 1]);
});

test("a condense that fails releases the messages that waited on it", async () => {
  test.setTimeout(240_000);
  const { page } = launched as LaunchedApp;
  await startCondense(page, stub);
  for (const words of WORDS.slice(0, 2)) await type(page, words);
  await expect(
    conversation(page).getByText(m.shellLastTurnWaitingFold(), { exact: true }),
  ).toHaveCount(2);
  stub.release("failed");
  await expect(
    conversation(page).getByText(m.shellLastTurnWaitingFold(), { exact: true }),
  ).toHaveCount(0);
  expect(arrived().slice(0, 2), "the condense failed, so nothing reached the model").toEqual([
    0, 0,
  ]);
  // The model recovers; the inbox retries the failed turn after 90 seconds.
  stub.release();
  await expect.poll(() => arrived().slice(0, 2), { timeout: 150_000 }).toEqual([1, 1]);
});

test("a restart while messages wait loses none of them", async () => {
  const first = launched as LaunchedApp;
  await startCondense(first.page, stub);
  for (const words of WORDS.slice(0, 2)) await send(first.page, words);
  await first.close();
  stub.release();
  launched = await launchApp({ userDataDir: first.userDataDir, homeDir: first.homeDir });
  await expect.poll(() => arrived().slice(0, 2), { timeout: 60_000 }).toEqual([1, 1]);
  expect(carried(stub, WORDS).order).toEqual(WORDS.slice(0, 2));
});

test("with the switch off a message is steered in as before", async () => {
  const { page } = launched as LaunchedApp;
  await page.evaluate(() => window.infinitary.settings.setHoldDuringCondense(false));
  await startCondense(page, stub);
  await type(page, WORDS[0] as string);
  await expect(conversation(page).getByText(WORDS[0] as string, { exact: true })).toBeVisible();
  await expect(
    conversation(page).getByText(m.shellLastTurnWaitingFold(), { exact: true }),
  ).toHaveCount(0);
  stub.release();
  await expect.poll(() => arrived()[0], { timeout: 60_000 }).toBe(1);
});
