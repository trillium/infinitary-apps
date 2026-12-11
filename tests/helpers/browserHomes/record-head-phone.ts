import { CardStore } from "../../../src/core/storage/cardStore";
import { openDatabase } from "../../../src/core/storage/db";
import { CREWMATE_FILES_TASK } from "../../fixtures/crewmateTabFiles";
import type { HomeRead } from "../browserFreshHome";
import seedTaskAndTranscript, { asked as taskReads } from "./crewmate-tab-files";

const CARD = "record-head-theme";

/** The task's record and Crewmate tab, and the thread of its decision card, which the stage shows first. */
export const asked: HomeRead[] = [...taskReads, ["inf:cards:thread", [CARD]]];

/**
 * The Crewmate tab's files test's idle task with a ready decision card on it,
 * so its record's head reads Waiting on you beside the core's own reason for
 * a waiting decision, as a task waiting on the captain's choice does.
 */
export default function seed(userDataDir: string): void {
  seedTaskAndTranscript(userDataDir);
  const db = openDatabase(userDataDir);
  try {
    new CardStore(db).upsert({
      id: CARD,
      taskId: CREWMATE_FILES_TASK,
      author: "crewmate",
      meta: "crewmate",
      status: "ready",
      createdAt: Date.UTC(2026, 10, 30, 17, 3),
      priority: 20,
      title: "Which theme should Settings open on?",
      body: "<p>The toggle is in. Pick the theme Settings opens on.</p>",
      actions: [
        { id: "light", label: "Light", default: true },
        { id: "dark", label: "Dark" },
      ],
    });
  } finally {
    db.close();
  }
}
