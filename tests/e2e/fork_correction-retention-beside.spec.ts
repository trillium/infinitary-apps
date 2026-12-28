import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { CORRECTION_OFFER_WORDS } from "@shared/correctionWords";
import { openDatabase } from "../../src/core/storage/db";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { askFirstmate } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { seedProject } from "./projectSeed";
import { readKnowledgeData } from "./savedData";
import {
  CORRECTION_CAPTION,
  CORRECTION_KEEP_EVERYWHERE,
  CORRECTION_KEEP_HARBOR,
  CORRECTION_PROJECT,
  CORRECTION_RULE,
  type CorrectionRetentionSeen,
  correctionRetention,
} from "./scenarios/correctionRetention";
import { citingBeside } from "./scenarios/fork_citeBeside";
import { showCard, shownEntry } from "./stack";
import { pressKey } from "./windowKeys";

/** Intent: FORK-1954, from the error sweep that found five revisions of a Keep
 * everywhere saved unheard: a direction save citing the captain's Keep in
 * app_change's own from, beside its value, is heard from that click at that
 * Keep's reach or refused, as one citing it in the value is
 * (`correction-retention.spec.ts`). The stand-in proves plumbing, never a
 * real model's obedience. */
function seed(): string {
  const dir = scratchDir("correction-beside-");
  const folder = join(dir, "harbor");
  mkdirSync(folder, { recursive: true });
  const db = openDatabase(dir);
  try {
    seedProject(db, { ...CORRECTION_PROJECT, path: folder, setupKind: "adopt", runsOn: null });
  } finally {
    db.close();
  }
  return dir;
}
function directions(dir: string): { scope: string; text: string }[] {
  return readKnowledgeData(dir, (db) => db.prepare("SELECT scope, text FROM directions").all()) as {
    scope: string;
    text: string;
  }[];
}
async function open(dir: string, readings: CorrectionRetentionSeen): Promise<LaunchedApp> {
  return launchApp({
    userDataDir: dir,
    withMockProvider: true,
    scenarios: [citingBeside(correctionRetention(readings))],
  });
}

test("Keep everywhere cited beside the value saves the rule for every project, heard from that click", async () => {
  const dir = seed();
  const readings: CorrectionRetentionSeen = { questions: [], saved: [] };
  const running = await open(dir, readings);
  try {
    await askFirstmate(running.page, CORRECTION_CAPTION);
    await showCard(running.page, CORRECTION_OFFER_WORDS.title);
    await expect(
      cardBody(running.page, CORRECTION_OFFER_WORDS.title).getByText(CORRECTION_RULE, {
        exact: true,
      }),
    ).toBeVisible();
    await pressKey(
      shownEntry(running.page).getByRole("button", {
        name: CORRECTION_KEEP_EVERYWHERE,
        exact: true,
      }),
      "Enter",
    );
    // The case reads kept only once the saved revision is heard from that click.
    await expect.poll(() => readings.saved.length).toBeGreaterThan(0);
    expect(JSON.parse(readings.saved[0] ?? "{}")).toMatchObject({
      scope: "everywhere",
      text: CORRECTION_RULE,
      heard: { from: "card" },
    });
    expect(directions(dir)).toEqual([{ scope: "everywhere", text: CORRECTION_RULE }]);
  } finally {
    await running.close();
  }
});

test("Keep for Harbor cited beside the value refuses a save everywhere, and saves the rule for Harbor", async () => {
  const dir = seed();
  const readings: CorrectionRetentionSeen = { questions: [], saved: [], widenFirst: true };
  const running = await open(dir, readings);
  try {
    await askFirstmate(running.page, CORRECTION_CAPTION);
    await showCard(running.page, CORRECTION_OFFER_WORDS.title);
    await pressKey(
      shownEntry(running.page).getByRole("button", { name: CORRECTION_KEEP_HARBOR, exact: true }),
      "Enter",
    );
    await expect.poll(() => readings.saved.length).toBeGreaterThan(0);
    expect(readings.widened).toContain(
      `kept the instruction at scope ${CORRECTION_PROJECT.id}, not everywhere`,
    );
    expect(JSON.parse(readings.saved[0] ?? "{}")).toMatchObject({
      scope: CORRECTION_PROJECT.id,
      heard: { from: "card" },
    });
    expect(directions(dir)).toEqual([{ scope: CORRECTION_PROJECT.id, text: CORRECTION_RULE }]);
  } finally {
    await running.close();
  }
});
