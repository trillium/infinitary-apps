import { ANSWER_DONE_ACTION_ID } from "@shared/cardLeave";
import type { Card } from "@shared/cards";
import type { DecisionAnswer, DecisionQuestion } from "@shared/decisions";
import { afterEach, describe, expect, it, vi } from "vitest";
import { freshDatabase as openInMemoryDatabase } from "../../../tests/helpers/database";
import { CardService } from "../orchestrator/cardService";
import { CardStore } from "../storage/cardStore";
import type { AppDatabase } from "../storage/db";
import { SettingsStore } from "../storage/settingsStore";
import type { TaskRecord } from "../storage/taskRecords";
import { type LegacyTaskStatus, seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { NOTE_DIGEST_RETRY_MS, NoteDigest } from "./fork_noteDigest";

/**
 * The morning digest, from the captain's ask "One daily digest": each
 * morning one note lists every no-question note from the day before, one
 * line each with its task, and those tasks close; a note that names
 * unfinished work, or whose task has another open card, stays out and stays
 * open. The card stack and the task record are real; only the decision
 * model is scripted, answering by the note's title.
 */

const YESTERDAY_NOON = new Date(2026, 11, 20, 12, 0).getTime();
const MORNING = new Date(2026, 11, 21, 7, 30).getTime();

type Reply = "finished" | "unfinished" | "fail";

function answer(reply: Reply): DecisionAnswer {
  return reply === "fail"
    ? { value: "unclear", outcome: "failed", reason: "timeout", version: "nd1" }
    : { value: reply, outcome: "answered", version: "nd1" };
}

const opened: AppDatabase[] = [];
const started: CardService[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const cards of started.splice(0)) cards.dispose();
  for (const db of opened.splice(0)) db.close();
});

function stack(script: (title: string) => Reply = () => "finished") {
  const db = openInMemoryDatabase();
  opened.push(db);
  const tasks = new TaskService({ db, strict: true });
  const store = new CardStore(db);
  const settings = new SettingsStore(db);
  const clock = { now: MORNING };
  const closed = vi.fn(() => false);
  const responded = vi.fn();
  const service = (close: () => boolean) =>
    new CardService({
      now: () => clock.now,
      tasks,
      cardStore: store,
      syncCaptainGate: () => {},
      closeAnsweredTask: close,
      captainResponded: responded,
      settleFacts: () => undefined,
      followupNotice: () => undefined,
      broadcastCrewCounts: () => {},
      broadcastEvent: () => {},
      broadcastCards: () => {},
      broadcastThread: () => {},
    });
  const asked: string[] = [];
  const read: string[] = [];
  let on = true;
  // The stack as the app starts it: every card seeded before this is on it.
  const start = () => {
    const cards = service(closed);
    started.push(cards);
    const digest = new NoteDigest({
      cards,
      tasks,
      settings,
      models: {
        allowsUse: () => on,
        decide: async (
          _caller: unknown,
          state: { facts: Record<string, unknown> },
          questions: Record<string, DecisionQuestion>,
        ) => {
          asked.push(String(state.facts.note_title));
          const reply = script(String(state.facts.note_title));
          return Object.fromEntries(Object.keys(questions).map((id) => [id, answer(reply)]));
        },
      },
      crew: {
        read: (cardId) => {
          read.push(cardId);
          const shown = cards.shown(cardId);
          if (shown) cards.pressNote(shown, undefined, "host");
        },
      },
      now: () => clock.now,
      hour: 7,
    });
    const digests = () => [...cards.values()].filter((shown) => shown.author === "firstmate");
    return { cards, digest, digests };
  };
  /** A task as seeded; `merged` closes it done, as a merge closes its task. */
  const task = (
    id: string,
    title: string,
    status: LegacyTaskStatus | "merged",
    answerTask = false,
  ) => {
    seedTask(tasks, {
      id,
      title,
      status: status === "merged" ? "idle" : status,
      ...(answerTask
        ? { shape: { kind: "research" as const, deliverable: "answer" as const } }
        : {}),
    });
    if (status === "merged") tasks.close(id, { status: "done", reason: "merged", actor: "host" });
    return tasks.get(id) as TaskRecord;
  };
  const card = (taskId: string, name: string, fields: Partial<Card> & Pick<Card, "title">) => {
    const written: Card = {
      id: `card-${taskId}-${name}`,
      taskId,
      author: "crewmate",
      body: "<p>Done.</p>",
      meta: "crew",
      status: "ready",
      priority: 10,
      createdAt: YESTERDAY_NOON,
      actions: [],
      ...fields,
    };
    store.upsert(written);
    // The app was running when the note went up: its offer is dated then.
    const morning = clock.now;
    clock.now = written.createdAt;
    service(() => false).dispose();
    clock.now = morning;
    return written.id;
  };
  /** The open cards a fresh start of the app would show. */
  const live = () => {
    const fresh = service(() => false);
    const ids = fresh.taskSnapshot().map((shown) => shown.id);
    fresh.dispose();
    return ids;
  };
  return {
    tasks,
    store,
    settings,
    clock,
    closed,
    responded,
    asked,
    read,
    task,
    card,
    live,
    start,
    turnOff: () => {
      on = false;
    },
  };
}

describe("the morning digest", () => {
  it("holds yesterday's finished notes in one note, then reads each, closing an answer as Done", async () => {
    const s = stack((title) => (title.startsWith("The setup guide") ? "unfinished" : "finished"));
    const exportStall = s.task("export", "Find why the export stalls", "idle", true);
    const release = s.task("release", "Word the release notes plainly", "merged");
    s.task("docs", "Check the setup guide", "idle");
    const answerNote = s.card("export", "answer", {
      title: "The export stalls because the second page never loads",
      body: "<p>The second page's request never returns.</p><details><summary>How I checked</summary><p>I watched the request log for a full export.</p></details>",
      answering: true,
    });
    const releaseNote = s.card("release", "merged", {
      title: "The release notes read in plain words",
      body: "<p>Every line now says what changed for a person.</p>",
      createdAt: YESTERDAY_NOON + 60_000,
    });
    const docsNote = s.card("docs", "checked", {
      title: "The setup guide is checked on the Mac",
      body: "<p>The Mac steps work.</p><details><summary>Not done</summary><p>The Windows steps are not checked.</p></details>",
    });

    const app = s.start();
    await app.digest.tick();

    expect(s.asked.sort()).toEqual(
      [
        "The export stalls because the second page never loads",
        "The release notes read in plain words",
        "The setup guide is checked on the Mac",
      ].sort(),
    );
    const [digest] = app.digests();
    expect(app.digests()).toHaveLength(1);
    expect(digest?.title).toBe("Notes from yesterday");
    expect(digest?.actions).toEqual([]);
    const body = digest?.body ?? "";
    // One line per held note, oldest first, each naming its task by key.
    const lines = [...body.matchAll(/<li>(.*?)<\/li>/g)].map((match) => match[1]);
    expect(lines).toEqual([
      `<span class="inf-mono">${exportStall.key}</span> The export stalls because the second page never loads`,
      `<span class="inf-mono">${release.key}</span> The release notes read in plain words`,
    ]);
    // The digest holds each note's whole words, a folded section's too.
    expect(body).toContain("<p>I watched the request log for a full export.</p>");
    expect(body).toContain("<p>Every line now says what changed for a person.</p>");
    expect(body).toContain("2 notes from yesterday asked you nothing.");
    expect(body).not.toContain("The setup guide");

    expect(s.read).toEqual([answerNote, releaseNote]);
    expect(s.closed).toHaveBeenCalledWith(
      expect.objectContaining({ id: answerNote }),
      { how: "answer-done", action: ANSWER_DONE_ACTION_ID },
      "host",
      undefined,
    );
    expect(s.store.past(releaseNote)?.ending).toMatchObject({ how: "chose", by: "host" });
    // Each read acknowledges the note as the captain's press would.
    expect(s.responded.mock.calls.map(([shown, how]) => [shown.id, how])).toEqual([
      [answerNote, "close"],
      [releaseNote, "close"],
    ]);
    expect(s.live()).toEqual(expect.arrayContaining([docsNote, digest?.id]));
    expect(s.live()).not.toContain(answerNote);
    expect(s.live()).not.toContain(releaseNote);
    expect(s.settings.getNoteDigestDay()).toBe(new Date(2026, 11, 21).getTime());

    // Once a day: a later minute the same morning asks and posts nothing more.
    s.clock.now += 60 * 60 * 1000;
    await app.digest.tick();
    expect(s.asked).toHaveLength(3);
    expect(app.digests()).toHaveLength(1);
  });

  it("leaves out, unasked, a note whose task has another open card", async () => {
    const s = stack();
    s.task("repeat", "Stop repeating the same review", "idle", true);
    s.card("repeat", "plan", {
      title: "Stop repeating the same review",
      createdAt: YESTERDAY_NOON - 60 * 60 * 1000,
      actions: [
        { id: "approve-plan", label: "Approve plan", default: true },
        { id: "not-now", label: "Not now" },
      ],
    });
    const note = s.card("repeat", "answer", {
      title: "Reviews repeat because each restart asks again",
      answering: true,
    });

    const app = s.start();
    await app.digest.tick();

    expect(s.asked).toEqual([]);
    expect(app.digests()).toEqual([]);
    expect(s.read).toEqual([]);
    expect(s.live()).toEqual(expect.arrayContaining(["card-repeat-plan", note]));
  });

  it("leaves out, unasked, a note whose task waits in the backlog or has a turn starting or running", async () => {
    const s = stack();
    s.task("parked", "Measure the install", "idle");
    expect(s.tasks.starts.setQueued("parked", "unqueue-task", { actor: "captain" })).toEqual({
      ok: true,
      changed: true,
    });
    s.task("starting", "Measure the build", "idle");
    s.tasks.turns.setActivity("starting", "starting");
    s.task("running", "Measure the tests", "idle");
    s.tasks.turns.setActivity("running", "running");
    const notes = [
      s.card("parked", "note", { title: "The install takes a minute" }),
      s.card("starting", "note", { title: "The build takes four minutes" }),
      s.card("running", "note", { title: "The tests take two minutes" }),
    ];

    const app = s.start();
    await app.digest.tick();

    expect(s.asked).toEqual([]);
    expect(app.digests()).toEqual([]);
    expect(s.read).toEqual([]);
    expect(s.live()).toEqual(expect.arrayContaining(notes));
  });

  it("asks only about yesterday's notes that carry no step for the captain, and nothing before the morning's hour", async () => {
    const s = stack();
    s.task("today", "Measure the build", "completed");
    s.task("older", "Measure the install", "completed");
    s.task("steps", "Hand over the signing step", "completed");
    s.card("today", "note", { title: "The build takes four minutes", createdAt: MORNING - 60_000 });
    s.card("older", "note", {
      title: "The install takes a minute",
      createdAt: YESTERDAY_NOON - 24 * 60 * 60 * 1000,
    });
    const signing = s.card("steps", "note", {
      title: "The signing step is yours",
      requiredActions: [
        {
          id: "sign",
          target: "This Mac",
          title: "Sign the build",
          consequence: "The build stays unsigned.",
          whyOnlyYou: "Signing needs your certificate.",
          instructions: ["Run the signing command."],
          criterion: "The build is signed.",
          prerequisites: [],
          completion: { kind: "manual", label: "Signed" },
        },
      ],
    } as Partial<Card> & Pick<Card, "title">);
    s.task("screen", "Hand over the sign-in", "completed");
    const signIn = s.card("screen", "note", {
      title: "The sign-in is yours",
      screenStep: {
        where: "task browser",
        kind: "sign-in",
        open: "https://github.com/login",
        whyOnlyYou: "Only you can sign in to your account",
      },
    });
    s.task("yesterday", "Measure the tests", "completed");
    s.card("yesterday", "note", { title: "The tests take two minutes" });

    s.clock.now = new Date(2026, 11, 21, 6, 59).getTime();
    const app = s.start();
    await app.digest.tick();
    expect(s.asked).toEqual([]);

    s.clock.now = new Date(2026, 11, 21, 7, 0).getTime();
    await app.digest.tick();
    expect(s.asked).toEqual(["The tests take two minutes"]);
    expect(app.digests()).toHaveLength(1);
    expect(s.live()).toEqual(expect.arrayContaining([signing, signIn]));
  });

  it("asks a morning whose every question failed again an hour later, and posts nothing meanwhile", async () => {
    let reply: Reply = "fail";
    const s = stack(() => reply);
    s.task("release", "Word the release notes plainly", "completed");
    s.card("release", "merged", { title: "The release notes read in plain words" });

    const app = s.start();
    await app.digest.tick();
    expect(s.asked).toHaveLength(1);
    expect(app.digests()).toEqual([]);
    expect(s.settings.getNoteDigestDay()).toBeNull();

    s.clock.now += NOTE_DIGEST_RETRY_MS - 60_000;
    await app.digest.tick();
    expect(s.asked).toHaveLength(1);

    reply = "finished";
    s.clock.now += 60_000;
    await app.digest.tick();
    expect(s.asked).toHaveLength(2);
    expect(app.digests()).toHaveLength(1);
  });

  it("asks a morning whose digest could not be written again an hour later, not each minute", async () => {
    const s = stack();
    s.task("release", "Word the release notes plainly", "completed");
    const note = s.card("release", "merged", { title: "The release notes read in plain words" });

    const app = s.start();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(app.cards, "addRecordedFirstmateNote").mockImplementationOnce(() => {
      throw new Error("SQLITE_FULL: database or disk is full");
    });
    await app.digest.tick();
    expect(s.asked).toHaveLength(1);
    expect(app.digests()).toEqual([]);
    expect(s.read).toEqual([]);
    expect(s.settings.getNoteDigestDay()).toBeNull();

    s.clock.now += 60_000;
    await app.digest.tick();
    expect(s.asked).toHaveLength(1);

    s.clock.now += NOTE_DIGEST_RETRY_MS;
    await app.digest.tick();
    expect(s.asked).toHaveLength(2);
    expect(app.digests()).toHaveLength(1);
    expect(s.read).toEqual([note]);
  });

  it("with its use off, asks, posts and reads nothing", async () => {
    const s = stack();
    s.task("release", "Word the release notes plainly", "completed");
    const note = s.card("release", "merged", { title: "The release notes read in plain words" });
    s.turnOff();

    const app = s.start();
    await app.digest.tick();

    expect(s.asked).toEqual([]);
    expect(app.digests()).toEqual([]);
    expect(s.read).toEqual([]);
    expect(s.live()).toContain(note);
    expect(s.settings.getNoteDigestDay()).toBeNull();
  });
});
