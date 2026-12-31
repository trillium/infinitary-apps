import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { EVERYWHERE_SCOPE } from "../../src/core/knowledge/access";
import { KnowledgeService } from "../../src/core/knowledge/knowledgeService";
import type { HeldForRetiredDirectionFacts } from "../../src/core/orchestrator/fork_heldForRetiredDirection";
import { captainTurn, renderWake } from "../../src/core/orchestrator/wakes";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import * as m from "../../src/shared/i18n/messages.generated";
import type { CrewStop } from "../../src/shared/tasks";
import { scratchDir } from "../helpers/scratchDirs";
import { waitForFirstmateIdle } from "./crew";
import { askFirstmate } from "./lastTurn";
import { type LaunchedApp, launchApp } from "./launch";
import { served, sinceLastUser } from "./providerRequest";
import { readSavedData } from "./savedData";
import { settingRow, settingsSection } from "./settings";
import { pressWindowKey } from "./windowKeys";

/**
 * Intent: the captain's ask of Dec 29, 2026 ("We get the info, we use the
 * info to identify gaps, we evaluate those gaps to close"), on the gap the
 * test-failure sweep found: four tasks stopped for the hard-stop direction
 * stayed in the backlog two days after the captain retired it. When a
 * direction is retired, the first mate wakes every task whose crew stop, or
 * its own park, says it is held for it, behind a Settings switch the fork
 * ships on.
 *
 * The app is the built one through the hermetic launcher; the first mate's
 * model is the scripted stand-in, so this proves what the host serves and
 * does with the stand-in's calls, not a real model's judgment.
 */

const HARD_STOP = {
  id: "hard-stop",
  text: "Hard stop: start, resume, steer or merge no work and run no automations until the captain says to resume.",
};
const RELEASE_HOLD = {
  id: "fork-release-hold",
  text: "Hold the fork's release until the next rebuild is ready.",
};
/** The stop a crewmate wrote on Dec 26 for the hard stop, with its id. */
const HELD: CrewStop = {
  by: "crewmate",
  why: "Standing direction d:hard-stop, the captain's words: Hard stop all work including all automations until further notice.",
  until: "The captain says to resume work.",
  owner: "captain",
};
const RELEASE_STOP: CrewStop = {
  by: "crewmate",
  why: "Standing direction d:fork-release-hold holds the release.",
  until: "The next rebuild is ready.",
  owner: "captain",
};
/** ROT-119's park reason of Dec 27, written by the first mate itself. */
const PARK_REASON =
  "Held under the captain's hard stop (d:hard-stop); on resume, run its read-only voice check on m1studio1.";
const RESUME = "The hard stop is over, resume work.";
const START_REASON = "Its hold was the hard stop d:hard-stop, which the captain retired.";

type Seeded = {
  held: { id: string; key: string };
  parked: { id: string; key: string };
  other: { id: string; key: string };
};

/**
 * Before the first launch, with the stores the core shares: two started
 * tasks its crew moved to the backlog, one for the hard stop with the first
 * mate's captain stop after it as the four tasks had, and one for another
 * direction, and one the first mate parked itself for the hard stop; both
 * directions stand unless `retired` names one.
 */
function seed(userDataDir: string, retired?: string): Seeded {
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const toBacklog = (
    id: string,
    title: string,
    move: Parameters<TaskService["starts"]["setQueued"]>[2],
  ) => {
    // Started work holds a conversation; one with none is a start that began
    // nothing, which the app returns to unstarted when it opens (`TaskStarts`).
    seedTask(tasks, { id, title, status: "idle", sessionFile: `${id}.jsonl` });
    const moved = tasks.starts.setQueued(id, "unqueue-task", move);
    if (!moved.ok) throw new Error(moved.text);
    const declared = tasks.starts.declareCaptainStop(id, "firstmate");
    if (!declared.ok) throw new Error(declared.text);
    return { id, key: tasks.get(id)?.key ?? id };
  };
  const stopped = (id: string, title: string, stop: CrewStop) =>
    toBacklog(id, title, { actor: "crewmate", reason: stop.why, stop });
  const held = stopped("serve-agentic", "Serve agentic on the runner pool", HELD);
  const other = stopped("cut-release", "Cut the fork's next release", RELEASE_STOP);
  const parked = toBacklog("voice-check", "Run the read-only voice check", {
    actor: "firstmate",
    reason: PARK_REASON,
  });
  db.close();
  const knowledge = new KnowledgeService({
    dir: join(userDataDir, "knowledge"),
    projects: { list: () => [], get: () => undefined },
  });
  try {
    for (const direction of [HARD_STOP, RELEASE_HOLD])
      knowledge.directions.change({
        op: "add",
        ...direction,
        scope: EVERYWHERE_SCOPE,
        reason: "The captain asked for it.",
      });
    if (retired)
      knowledge.directions.change({
        op: "retire",
        id: retired,
        expectedRevision: 1,
        reason: "The captain said to resume.",
      });
  } finally {
    knowledge.close();
  }
  return { held, parked, other };
}

/** The wake the first mate is served about the held task, as the host frames it. */
function heldWake(held: Seeded["held"]) {
  const facts: HeldForRetiredDirectionFacts = {
    kind: "held-for-retired-direction",
    task: { id: held.id, key: held.key, title: "Serve agentic on the runner pool" },
    direction: { id: "d:hard-stop", revision: 2, text: HARD_STOP.text },
    hold: { by: "crew", stop: HELD },
    captainStop: true,
  };
  return served({ kind: "wake", origin: "agent", body: renderWake({ facts }) });
}

/** First mate turns that opened on these words: a turn's later steps carry them again with tool results. */
const turnsOpenedOn = (app: LaunchedApp, words: string): number =>
  (app.mockProvider?.requestBodies() ?? []).filter((body) => {
    const { user, results } = sinceLastUser(body);
    return results.length === 0 && user.includes(words);
  }).length;

const inBacklog = (userDataDir: string, id: string) =>
  readSavedData(userDataDir, (db) => {
    const row = db.prepare("SELECT backlog_since FROM task_execution WHERE task_id = ?").get(id) as
      | { backlog_since: number | null }
      | undefined;
    return row?.backlog_since != null;
  });

/** The first mate's inbox rows still holding a wake about held work. */
const untoldWakes = (userDataDir: string) =>
  readSavedData(userDataDir, (db) => {
    const row = db
      .prepare(
        "SELECT COUNT(*) AS n FROM inbox WHERE recipient = 'firstmate' AND payload LIKE '%held-for-retired-direction%'",
      )
      .get() as { n: number };
    return row.n;
  });

const startLine = (userDataDir: string, id: string) =>
  readSavedData(userDataDir, (db) => {
    const rows = db
      .prepare("SELECT data_json FROM task_events WHERE task_id = ? AND kind = 'note'")
      .all(id) as { data_json: string | null }[];
    for (const row of rows) {
      const data = JSON.parse(row.data_json ?? "{}") as {
        backlog?: string;
        basis?: { reason?: string };
      };
      if (data.backlog === "left") return data.basis?.reason;
    }
    return undefined;
  });

test("retiring the hard stop on the captain's word wakes the first mate about the task its crewmate stopped for it, and its start takes the task out of the backlog", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-held-retired-");
  const { held, parked, other } = seed(userDataDir);
  const app = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { page } = app;
    const mock = app.mockProvider;
    if (!mock) throw new Error("The scripted provider is required");
    await waitForFirstmateIdle(page);

    await test.step("Settings, General shows the switch, on in a fresh home", async () => {
      await pressWindowKey(app.app, ",", ["meta"]);
      await expect(settingsSection(page, "general")).toBeVisible();
      await expect(
        settingRow(page, "retired-direction-wakes").getByRole("switch", {
          name: m.settingsRetiredDirectionWakesTitle(),
        }),
      ).toBeChecked();
      await page.keyboard.press("Escape");
    });

    const wake = heldWake(held);
    const started = mock.scriptFirstmateTurn(wake, [
      {
        name: "update_task",
        args: { task: held.key, start_now: true, reason: START_REASON },
      },
    ]);
    const retired = mock.scriptFirstmateTurn(
      served({ kind: "user", origin: "captain", body: renderWake(captainTurn(RESUME, false)) }),
      [
        {
          name: "app_change",
          args: {
            action: "direction",
            value: { op: "retire", id: "d:hard-stop", expectedRevision: 1 },
            evidence: RESUME,
          },
        },
      ],
    );
    expect(inBacklog(userDataDir, held.id)).toBe(true);
    await askFirstmate(page, RESUME);
    expect(retired.outcome().state).toBe("closed");

    await expect.poll(() => started.outcome().state, { timeout: 60_000 }).toBe("closed");
    await expect.poll(() => inBacklog(userDataDir, held.id), { timeout: 30_000 }).toBe(false);
    expect(startLine(userDataDir, held.id)).toBe(START_REASON);
    // One wake about each task held for the hard stop, the one the first mate
    // parked itself included, and none about the task stopped for a direction that stands.
    expect(turnsOpenedOn(app, `Task ${held.key} "Serve agentic`)).toBe(1);
    await expect
      .poll(
        () =>
          turnsOpenedOn(
            app,
            `Task ${parked.key} "Run the read-only voice check" waits in the backlog where you parked it`,
          ),
        { timeout: 30_000 },
      )
      .toBe(1);
    expect(turnsOpenedOn(app, `Task ${other.key} `)).toBe(0);
    expect(inBacklog(userDataDir, other.id)).toBe(true);
  } finally {
    await app.close();
  }
});

test("a retirement made while the app was closed is told once at the next start, and not again at the start after", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-held-retired-closed-");
  const { held, parked } = seed(userDataDir, HARD_STOP.id);
  const wakeWords = [`Task ${held.key} "Serve agentic`, `Task ${parked.key} "Run the read-only`];

  const first = await launchApp({ userDataDir, withMockProvider: true });
  try {
    await waitForFirstmateIdle(first.page);
    await expect
      .poll(() => wakeWords.map((words) => turnsOpenedOn(first, words)), { timeout: 60_000 })
      .toEqual([1, 1]);
    // The inbox deletes a wake's row only when the turn that served it ends,
    // and serves a row still there again at the next start, so the first
    // launch closes only once both rows are gone.
    await expect.poll(() => untoldWakes(userDataDir), { timeout: 60_000 }).toBe(0);
  } finally {
    await first.close();
  }

  const again = await launchApp({ userDataDir, withMockProvider: true });
  try {
    await waitForFirstmateIdle(again.page);
    // Ask something, so a wake queued at this start would be served in this turn or before it.
    await askFirstmate(again.page, "Anything new?");
    await waitForFirstmateIdle(again.page);
    expect(wakeWords.map((words) => turnsOpenedOn(again, words))).toEqual([0, 0]);
    expect(inBacklog(userDataDir, held.id)).toBe(true);
  } finally {
    await again.close();
  }
});
