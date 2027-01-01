/**
 * @journey-area src/core/claude/
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { reportSummary } from "@shared/feed";
import * as m from "@shared/i18n/messages.generated";
import {
  commandToolWords,
  keptNoteGone,
  keptNoteOpening,
} from "../../src/core/claude/fork_keptWords";
import { appPathsFor, crewmateSessionsDir } from "../../src/core/paths";
import { FIRSTMATE_PERSONA } from "../../src/core/pi/piResources";
import { CLAUDE_SEAT_TOOL_PREFIX } from "../../src/core/storage/sessionReader";
import { SessionRecordStore } from "../../src/core/storage/sessionRecordStore";
import { TaskStore } from "../../src/core/storage/taskRecords";
import { scratchDir } from "../helpers/scratchDirs";
import { launchSignedInClaude } from "./claudeAccount";
import { CLAUDE_CREW_ACCOUNT, launchClaudeCrew } from "./claudeCrew";
import { NO_CLAUDE_LOGIN_USER } from "./claudeSeat";
import { waitForFirstmateIdle } from "./crew";
import { builtAppDir, type LaunchedApp } from "./launch";
import { mainProcessSettled } from "./mainProcess";
import { mockProviderOverrideModelsJson } from "./mockModels";
import {
  type MockProviderServer,
  SPAWN_PROMPT_MARKER,
  STEER_PROMPT_MARKER,
  startMockProvider,
} from "./mockProvider";
import { promptInput } from "./prompt";
import {
  providerToolCalls,
  requestToolNames,
  servedInstructions,
  sinceLastUser,
} from "./providerRequest";
import { reportLine, taskKey } from "./rails";
import { readSavedData } from "./savedData";
import {
  KEPT_FIRST_REPORT,
  KEPT_LATER_ANSWER,
  KEPT_LATER_STEER,
  KEPT_MARKER,
  KEPT_SECOND_REPORT,
  KEPT_STEER,
  KEPT_TITLE,
  keptConversation,
} from "./scenarios/fork_keptConversation";

/**
 * The task's goal, part 6, end to end through the real app: a journey with
 * the scripted client reopens a recorded conversation under a changed prompt
 * and tool list and reads the same session id, the note once, and a working
 * call to a renamed tool. The first launch is one build and the second a newer
 * one, by its version, so the prompt the conversation recorded has changed.
 * Both serve the app's tools as commands in the crewmate's shell, as every
 * build since upstream v0.8.24 does, so the `report` tool an earlier build's
 * client recorded is written into the conversation's record between them
 * (`recordTypedReport`): the recorded tool list has changed too, and `report`
 * is no longer a tool under that name. The crewmate's client is
 * the Claude client the SDK ships, boxed, and its model is the stand-in
 * (`scenarios/fork_keptConversation.ts`); the session, its record, the note
 * and the tool's answer are the app's own.
 */

const OLDER_BUILD = "0.1.30";
const NEWER_BUILD = "0.1.31";
/** What the `report` tool is in a crewmate's shell, in a build that serves the app's tools as commands. */
const REPORT_COMMAND = "infinitary-task-axi report";

/** A main entry whose app reports `version`, as the next build of the same app would. */
function buildEntry(version: string, appDir = builtAppDir()): string {
  const entry = join(scratchDir("infinitary-newer-build-entry-"), "entry.mjs");
  writeFileSync(
    entry,
    `
    import { app } from "electron";
    app.setAppPath(${JSON.stringify(appDir)});
    app.getVersion = () => ${JSON.stringify(version)};
    await import(${JSON.stringify(pathToFileURL(join(appDir, "out/main/index.js")).href)});
  `,
  );
  return entry;
}

/**
 * Writes `report` into the tools the conversation's record names, as a build
 * that still served it typed stamped them: in what its client started on and
 * in what its crewmate was last told. A crewmate that began under such a
 * build brings both to this one.
 */
function recordTypedReport(userDataDir: string, taskId: string, sessionId: string): void {
  const store = new SessionRecordStore(crewmateSessionsDir(appPathsFor(userDataDir), taskId));
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const records = store.sidecar(sessionId).map((record) => {
    if (record.kind !== "contract" && record.kind !== "kept") return record;
    const tool_shas = { ...record.tool_shas, report: sha("report") };
    return { ...record, tool_shas, tools_sha: sha(JSON.stringify(tool_shas)) };
  });
  expect(records.map((record) => record.kind)).toContain("contract");
  writeFileSync(
    store.sidecarPath(sessionId),
    records.map((record) => `${JSON.stringify(record)}\n`).join(""),
  );
}

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

/** Every word a request's messages carry, unescaped: what its model reads of the conversation. */
function conversationWords(body: string): string {
  const words: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === "string") words.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value !== null && typeof value === "object") Object.values(value).forEach(collect);
  };
  collect((JSON.parse(body) as { messages?: unknown }).messages);
  return words.join("\n");
}

async function send(page: Page, words: string): Promise<void> {
  await waitForFirstmateIdle(page);
  const input = promptInput(page);
  await expect(input).toBeEnabled({ timeout: 30_000 });
  await input.click();
  await input.fill(words);
  await input.press("Enter");
}

test("a Claude crewmate's conversation goes on under its own id after an update that changed its prompt and tools, told once, with its recorded tool still answering", async () => {
  // Two launches of one app: each keeps the minute it would have as a test of its own.
  test.setTimeout(3 * 60_000);
  const homeDir = scratchDir("infinitary-home-");
  const mockProvider: MockProviderServer = await startMockProvider({
    scenarios: [keptConversation],
  });
  /** The model requests of the crewmate's client, oldest first. */
  const crewRequests = () => {
    const headers = mockProvider.requestHeaders();
    return mockProvider
      .requestBodies()
      .filter(
        (body, index) =>
          headers[index]?.["user-agent"]?.startsWith("claude-cli/") &&
          body.includes('"stream":true') &&
          !body.includes(FIRSTMATE_PERSONA) &&
          body.includes(KEPT_MARKER),
      );
  };
  let launched: LaunchedApp | undefined;
  try {
    // 1. The older build: the crewmate reports, and its task rests.
    launched = await launchClaudeCrew({ homeDir, reuseMockProvider: mockProvider });
    const { userDataDir } = launched;
    const quotaFixture = await launched.app.evaluate(
      () => process.env.INFINITARY_QUOTA_FIXTURE_DIR ?? "",
    );
    await send(launched.page, `${SPAWN_PROMPT_MARKER} ${KEPT_TITLE}`);
    const key = await taskKey(launched.page, KEPT_TITLE);
    await expect(
      reportLine(launched.page, key).filter({ hasText: reportSummary(KEPT_FIRST_REPORT) }),
    ).toBeVisible({ timeout: 60_000 });
    const id = await launched.page.evaluate(
      async (wanted) =>
        (await window.infinitary.tasks.board()).tasks.find((task) => task.key === wanted)?.id,
      key,
    );
    if (!id) throw new Error(`no task ${key}`);
    const saved = () => readSavedData(userDataDir, (db) => new TaskStore(db).get(id));
    const activity = () =>
      readSavedData(
        userDataDir,
        (db) =>
          (
            db.prepare("SELECT activity FROM tasks WHERE id = ?").get(id) as
              | { activity: string }
              | undefined
          )?.activity,
      );
    await expect.poll(activity, { timeout: 30_000 }).toBe("idle");
    const conversation = saved()?.sessionFile ?? "";
    expect(conversation).toMatch(/^[0-9a-f-]{36}$/);
    const before = crewRequests();
    const typedReport = `${CLAUDE_SEAT_TOOL_PREFIX}report`;
    expect(requestToolNames(before.at(-1) ?? "")).not.toContain(typedReport);
    expect(servedInstructions(before.at(-1) ?? "")).toContain(`"version":"${OLDER_BUILD}"`);
    await waitForFirstmateIdle(launched.page);
    await launched.close();
    launched = undefined;
    recordTypedReport(userDataDir, id, conversation);

    // 2. A newer build: the prompt and the tool list the conversation recorded both changed.
    launched = await launchSignedInClaude(CLAUDE_CREW_ACCOUNT, {
      reuseMockProvider: mockProvider,
      modelsJson: mockProviderOverrideModelsJson,
      claudeTurns: true,
      userDataDir,
      homeDir,
      entry: buildEntry(NEWER_BUILD),
      env: {
        USER: NO_CLAUDE_LOGIN_USER,
        INFINITARY_QUOTA_FIXTURE_DIR: quotaFixture,
      },
    });
    await mainProcessSettled(launched.app);
    await send(launched.page, `${STEER_PROMPT_MARKER}${KEPT_TITLE}: ${KEPT_STEER}`);
    await expect(
      reportLine(launched.page, key).filter({ hasText: reportSummary(KEPT_SECOND_REPORT) }),
    ).toBeVisible({ timeout: 60_000 });
    await expect.poll(activity, { timeout: 30_000 }).toBe("idle");

    // The same session id, and no note that it moved to a new conversation.
    expect(saved()?.sessionFile).toBe(conversation);
    const notes = readSavedData(userDataDir, (db) =>
      (
        db.prepare("SELECT text FROM task_events WHERE task_id = ? ORDER BY at, id").all(id) as {
          text: string;
        }[]
      ).map((event) => event.text),
    );
    expect(notes.filter((text) => text.startsWith("It moved to a new conversation"))).toEqual([]);
    expect(notes).not.toContain(m.taskRecordRenewedUpdate());

    // The turn after the update opened with the note, and went on in the kept conversation.
    const after = crewRequests().slice(before.length);
    const [first] = after;
    if (!first) throw new Error("the crewmate's client sent no request after the update");
    // The recorded tool is offered again, which the newer build alone serves no crewmate.
    expect(requestToolNames(first)).toContain(typedReport);
    const told = conversationWords(first);
    const noteOpening = keptNoteOpening(`${OLDER_BUILD}@`, `${NEWER_BUILD}@`);
    expect(occurrences(told, noteOpening)).toBe(1);
    expect(told).toContain(KEPT_FIRST_REPORT);
    const guidance = /crewmate guidance is saved at (.+?crewmate-guidance\.md)\. /.exec(told)?.[1];
    if (!guidance) throw new Error("the note names no saved guidance");
    expect(existsSync(guidance)).toBe(true);
    const guidanceText = readFileSync(guidance, "utf8");
    expect(guidanceText).toContain(`"version":"${NEWER_BUILD}"`);
    expect(guidanceText).toContain(REPORT_COMMAND);
    // The note's line for tools gone under their names, up to the first name it lists.
    const [goneOpening] = keptNoteGone([""]).split(CLAUDE_SEAT_TOOL_PREFIX);
    expect(told).toContain(`${goneOpening}${CLAUDE_SEAT_TOOL_PREFIX}`);
    expect(told).toContain(`${CLAUDE_SEAT_TOOL_PREFIX}report`);

    // The recorded tool still answers under its name, runs, and names the command that took its place.
    const called = after.find((body) =>
      providerToolCalls(body).some(
        (call) => call.name === typedReport && call.args.text === KEPT_SECOND_REPORT,
      ),
    );
    if (!called) throw new Error("no request carries the crewmate's call of its recorded tool");
    const answers = sinceLastUser(called).results.join("\n");
    expect(answers).toContain(commandToolWords(REPORT_COMMAND));

    // A later turn is told nothing again: the note stands once in the conversation.
    await send(launched.page, `${STEER_PROMPT_MARKER}${KEPT_TITLE}: ${KEPT_LATER_STEER}`);
    await expect
      .poll(() => crewRequests().some((body) => body.includes(KEPT_LATER_STEER)), {
        timeout: 60_000,
      })
      .toBe(true);
    const later = conversationWords(
      crewRequests().findLast((body) => body.includes(KEPT_LATER_STEER)) ?? "{}",
    );
    expect(occurrences(later, noteOpening)).toBe(1);
    expect(saved()?.sessionFile).toBe(conversation);

    const evidence = test.info().outputPath("evidence");
    mkdirSync(evidence, { recursive: true });
    writeFileSync(
      join(evidence, "kept-conversation.json"),
      JSON.stringify(
        {
          conversation,
          afterUpdate: saved()?.sessionFile,
          noteTimesInFirstRequest: occurrences(told, noteOpening),
          noteTimesInLaterRequest: occurrences(later, noteOpening),
          recordedToolAnswer: answers,
          laterAnswer: KEPT_LATER_ANSWER,
          movedNotes: notes.filter((text) => text.startsWith("It moved to a new conversation")),
        },
        null,
        2,
      ),
    );
  } finally {
    await launched?.close();
    await mockProvider.close();
  }
});
