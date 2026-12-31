import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { ANSWER_DONE_LABEL, NOTE_GOT_IT_LABEL } from "@shared/cardLeave";
import type { Card } from "@shared/cards";
import { decisionUse } from "@shared/decisionUses";
import { CardService } from "../../src/core/orchestrator/cardService";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { DECISION_USES_WORDS } from "../../src/renderer/src/settings/modelsWords";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountAuth, seedAccountRegistry, seedAccountStore } from "./accountFixtures";
import { seedRepo } from "./githubStub";
import { launchApp, SHORT_TICK } from "./launch";
import { readSavedData } from "./savedData";
import { noteDigestAnswers, UNFINISHED_WORDS } from "./scenarios/fork_noteDigest";
import { noteDone, showCard, shownCard, shownCardFrame } from "./stack";
import { pressKey } from "./windowKeys";

/**
 * The captain's "One daily digest": each morning one note lists every
 * no-question note from the day before, one line each linked to its task,
 * and those tasks close once the digest holds their words; a note that
 * names unfinished work, or whose task has another open card, stays out and
 * stays open (docs/card-threads.md, "The morning digest"). The digest's
 * hour is midnight here, so it runs as the app starts; the person's own
 * model is the stand-in (`scenarios/fork_noteDigest.ts`).
 */

const EXPORT = "The export stalls because the second page never loads";
const RELEASE = "The release notes read in plain words";
const SETUP = "The setup guide is checked on the Mac";
const REVIEWS = "Reviews repeat because each restart asks again";
const PLAN = "Stop repeating the same review";
const EXPORT_EVIDENCE = 'The request log shows page 2 sent with cursor="".';

function yesterdayNoon(): number {
  const at = new Date();
  at.setDate(at.getDate() - 1);
  at.setHours(12, 0, 0, 0);
  return at.getTime();
}

/**
 * Four crewmates' tasks, each with the card it showed yesterday, as the app
 * kept them: an answer task's answer, a merged change's closing note, a
 * docs pass that names steps not checked, and an answer task whose plan
 * card still waits beside its answer note. Each idle task keeps its working
 * copy, as a started task does.
 */
function seed(home: string): Record<string, string> {
  const db = openDatabase(home);
  const tasks = new TaskService({ db, strict: true });
  const store = new CardStore(db);
  const at = yesterdayNoon();
  const { repoDir } = seedRepo(home);
  const workspace = (id: string) => {
    const worktreeDir = join(home, `work-${id}`);
    const branch = `fm/task-${id}`;
    execFileSync("git", ["-C", repoDir, "worktree", "add", "-b", branch, worktreeDir], {
      stdio: "pipe",
    });
    return { repoDir, worktreeDir, branch };
  };
  const answer = { kind: "research" as const, deliverable: "answer" as const };
  const note = (taskId: string, name: string, fields: Partial<Card> & Pick<Card, "title">) =>
    store.upsert({
      id: `card-${taskId}-${name}`,
      taskId,
      author: "crewmate",
      meta: "crewmate",
      priority: 10,
      body: "<p>Done.</p>",
      status: "ready",
      createdAt: at,
      actions: [],
      ...fields,
    });
  seedTask(tasks, {
    ...workspace("export"),
    id: "export",
    title: "Find why the export stalls",
    status: "idle",
    shape: answer,
  });
  note("export", "why", {
    title: EXPORT,
    body: `<p>The export stalls because the second page of results never loads: the request asks for page 2 with an empty cursor.</p><details><summary>Evidence</summary><p>${EXPORT_EVIDENCE}</p></details>`,
    answering: true,
  });
  seedTask(tasks, {
    ...workspace("release"),
    id: "release",
    title: "Reword the release notes",
    status: "idle",
  });
  tasks.close("release", { status: "done", reason: "merged", actor: "host" });
  note("release", "merged", {
    title: RELEASE,
    body: "<p>The release notes now say what changed for people, in plain words.</p>",
    createdAt: at + 60_000,
  });
  seedTask(tasks, {
    ...workspace("setup"),
    id: "setup",
    title: "Check the setup guide",
    status: "idle",
  });
  note("setup", "checked", {
    title: SETUP,
    body: `<p>The setup guide works on the Mac.</p><p>${UNFINISHED_WORDS}; I run them next.</p>`,
    createdAt: at + 120_000,
  });
  seedTask(tasks, {
    ...workspace("repeat"),
    id: "repeat",
    title: "Find repeated work",
    status: "idle",
    shape: answer,
    gate: { kind: "captain", ref: "card-repeat-plan" },
  });
  note("repeat", "plan", {
    title: PLAN,
    body: "<p>I can stop the repeated review two ways.</p>",
    createdAt: at - 60 * 60 * 1000,
    priority: 20,
    answering: true,
    actions: [
      { id: "one-pass", label: "Review once", default: true },
      { id: "keep", label: "Keep it as it is" },
    ],
  });
  note("repeat", "reviews", {
    title: REVIEWS,
    body: "<p>Reviews repeat because each restart asks for a new review of the same version.</p>",
    createdAt: at + 180_000,
    answering: true,
  });
  // The app was running when the notes went up: each one's offer is dated then.
  new CardService({
    now: () => at + 180_000,
    tasks,
    cardStore: store,
    syncCaptainGate: () => {},
    closeAnsweredTask: () => false,
    captainResponded: () => {},
    settleFacts: () => undefined,
    followupNotice: () => undefined,
    broadcastCrewCounts: () => {},
    broadcastEvent: () => {},
    broadcastCards: () => {},
    broadcastThread: () => {},
  }).dispose();
  const keys = Object.fromEntries(
    ["export", "release", "setup", "repeat"].map((id) => [id, tasks.get(id)?.key ?? ""]),
  );
  db.close();
  return keys;
}

test("yesterday's notes that ask nothing go into one morning note, and their tasks close", async () => {
  test.setTimeout(180_000);
  const home = scratchDir("infinitary-note-digest-");
  const keys = seed(home);
  const asked: string[] = [];
  const launched = await launchApp({
    userDataDir: home,
    withMockProvider: true,
    scenarios: [noteDigestAnswers([EXPORT, RELEASE, SETUP, REVIEWS], asked)],
    env: { ...SHORT_TICK, INFINITARY_NOTE_DIGEST_HOUR: "0" },
  });
  try {
    const { page } = launched;
    await test.step("one note lists each finished note by its task, its words folded below", async () => {
      await showCard(page, m.cardNoteDigestTitle());
      const frame = shownCardFrame(page);
      await expect(frame.locator("li")).toHaveText([
        `${keys.export} ${EXPORT}`,
        `${keys.release} ${RELEASE}`,
      ]);
      // Each line's key links to its task.
      for (const key of [keys.export, keys.release])
        await expect(frame.locator(`li span[data-inf-key="${key}"]`)).toHaveCount(1);
      await expect(frame.locator("details summary")).toHaveText(m.cardNoteDigestWords());
      await expect(frame.locator("details")).toContainText(EXPORT_EVIDENCE);
      expect([...asked].sort()).toEqual([EXPORT, RELEASE, SETUP].sort());
    });

    await test.step("the answer closes as Done and the merged note is read, never withdrawn", async () => {
      await expect
        .poll(() => page.evaluate(() => window.infinitary.tasks.detail("export")))
        .toMatchObject({ status: "done", closedReason: "answered" });
      const endings = readSavedData(home, (db) => {
        const store = new CardStore(db);
        return ["card-export-why", "card-release-merged"].map((id) => store.past(id)?.ending);
      });
      expect(endings).toEqual([
        expect.objectContaining({ how: "chose", by: "host", label: ANSWER_DONE_LABEL }),
        expect.objectContaining({ how: "chose", by: "host", label: NOTE_GOT_IT_LABEL }),
      ]);
    });

    await test.step("a note that names unfinished work and a note with a plan card beside it stay", async () => {
      await showCard(page, SETUP);
      await showCard(page, REVIEWS);
      // Done would close the task and take the plan card down with it.
      await expect(noteDone(page)).toHaveAttribute("data-note-done", "got-it");
      await pressKey(noteDone(page), "Enter");
      await showCard(page, PLAN);
      await expect(shownCard(page, PLAN)).toBeVisible();
      expect((await page.evaluate(() => window.infinitary.tasks.detail("repeat"))).status).toBe(
        "active",
      );
    });
  } finally {
    await launched.close();
  }
});

test("Daily note digest is on in the Uses list until turned off from the keyboard", async () => {
  test.setTimeout(120_000);
  const home = scratchDir("infinitary-note-digest-uses-");
  const accountId = "uses-fixture";
  seedAccountStore(home, "openai-codex", accountId, { recursive: true, mode: 0o700 });
  seedAccountAuth(
    home,
    "openai-codex",
    accountId,
    {
      "openai-codex": {
        type: "oauth",
        access: "stand-in-access",
        refresh: "stand-in-refresh",
        expires: Date.now() + 86_400_000,
      },
    },
    { mode: 0o600 },
  );
  seedAccountRegistry(
    home,
    [
      {
        id: accountId,
        providerId: "openai-codex",
        label: "Standard",
        kind: "subscription_oauth",
        createdAt: Date.now(),
        enabled: true,
      },
    ],
    {},
    { mode: 0o600 },
  );
  const digest = decisionUse("note-digest");
  if (!digest) throw new Error("The note digest is a listed use");
  const launched = await launchApp({ userDataDir: home, withMockProvider: true });
  try {
    const { page } = launched;
    await pressKey(page.getByRole("button", { name: "Settings", exact: true }), "Enter");
    await pressKey(page.getByRole("tab", { name: "Intelligence", exact: true }), "Enter");
    // Decisions is a section beside Models, not inside it (correction-retention.spec.ts).
    const uses = page
      .locator('[data-slot-group="decisions"]')
      .getByRole("region", { name: DECISION_USES_WORDS.group, exact: true });
    const row = uses.getByRole("switch", { name: digest.name, exact: true });
    await expect(row).toHaveAttribute("aria-checked", "true");
    await pressKey(row, "Space");
    await expect(row).toHaveAttribute("aria-checked", "false");
    const saved = await page.evaluate(() => window.infinitary.models.decisions());
    expect(saved.uses?.find((use) => use.id === "note-digest")?.on).toBe(false);
  } finally {
    await launched.close();
  }
});
