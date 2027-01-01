import { expect, test } from "@playwright/test";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { askFirstmate, conversationReplies, leaveConversation, mateBubble } from "./lastTurn";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { regionShot } from "./pictures";
import { promptInput } from "./prompt";
import { recordCard, taskKeyLinks, taskKeyPart } from "./rails";
import {
  NO_TASK_WORDS,
  STARTED_ASK,
  startedReply,
  startedTask,
} from "./scenarios/fork_taskKeyReply";
import { cardSurface } from "./stack";

/**
 * The captain, of FIS-20 in a first mate message: "This needs to FIS-20 be a
 * direct link to the card/task automatically so I can just navigate to it".
 * In the desktop window's Conversation the key opens its task's record, and
 * a word shaped like a key that names no task stays text.
 */
test("a task's key in the first mate's message is a link that opens the task", async () => {
  const userDataDir = scratchDir("infinitary-conversation-task-key-");
  const db = openDatabase(userDataDir);
  const task = seedTask(new TaskService({ db, strict: true }), {
    id: "message-started",
    title: "Re-scope agentic to Infinitary",
    status: "queued",
    startPolicy: "on-request",
  });
  db.close();
  startedTask.key = task.key;
  const launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    scenarios: [startedReply],
  });
  try {
    const { app, page } = launched;
    await resizeWindow(app, page, { width: 1280, height: 800 });
    await expect(promptInput(page)).toBeEnabled({ timeout: 30_000 });
    await askFirstmate(page, STARTED_ASK);
    await leaveConversation(page);
    await mateBubble(page).click();
    const reply = conversationReplies(page).last();
    await expect(reply).toContainText(NO_TASK_WORDS);
    const links = taskKeyLinks(reply);
    await expect(links).toHaveCount(1);
    await expect(links).toHaveAttribute("data-task-key", task.key);
    await regionShot(cardSurface(page), test.info().outputPath("conversation-task-key.png"));
    await taskKeyPart(links, "number").click();
    await expect(recordCard(page)).toHaveAttribute("data-task-record", task.id);
  } finally {
    await launched.close();
  }
});
