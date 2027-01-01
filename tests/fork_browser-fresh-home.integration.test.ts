import type { InvokeResponse } from "@shared/ipc";
import { expect, test, vi } from "vitest";
import type { Core } from "../src/core/index";
import { CardStore } from "../src/core/storage/cardStore";
import { openDatabase } from "../src/core/storage/db";
import { WAKE_COALESCE_MS } from "../src/core/storage/inboxStore";
import { seedTask } from "../src/core/tasks/seedTask";
import { TaskService } from "../src/core/tasks/taskService";
import { readHome } from "./helpers/browserFreshHome";

/**
 * A seeded home of the browser layer (docs/testing.md, "The browser layer")
 * reads the same on a slow computer as on a fast one: a computer that reads it
 * only after the boot's wakes are due still finds the seed's card alone.
 */

vi.mock("../src/core/utilityQos", async (importOriginal) =>
  (await import("./helpers/unclampedQos")).unclampedQos(importOriginal),
);

vi.mock("../src/core/index", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/core/index")>();
  return {
    ...real,
    startCore: async (...host: Parameters<typeof real.startCore>): Promise<Core> => {
      const core = await real.startCore(...host);
      const dispatch = (async (channel: string, request: never) => {
        if (channel === "inf:cards:list") await wakesDelivered(core);
        return core.dispatch(channel as "inf:cards:list", request);
      }) as Core["dispatch"];
      return { ...core, dispatch };
    },
  };
});

/** Waits out the window a wake gathers in, then for the delivery it starts. */
async function wakesDelivered({ services }: Core): Promise<void> {
  await new Promise((done) => setTimeout(done, WAKE_COALESCE_MS + 500));
  await (services.firstmate as unknown as { drainInbox(): Promise<void> }).drainInbox();
}

test("a seeded home read after its boot's wakes are due holds the seed's card alone", async () => {
  const answers = await readHome((userDataDir) => {
    const db = openDatabase(userDataDir);
    try {
      const task = seedTask(new TaskService({ db, strict: true }), {
        id: "export-task",
        title: "Trim the quarterly export",
        status: "completed",
      });
      new CardStore(db).upsert({
        id: "export-card",
        taskId: task.id,
        author: "crewmate",
        priority: 15,
        title: "The export is ready to read",
        meta: task.title,
        body: "<p>It holds two files now.</p>",
        status: "ready",
        createdAt: Date.now(),
        actions: [],
      });
    } finally {
      db.close();
    }
  });
  const cards = answers.plain["inf:cards:list"] as InvokeResponse<"inf:cards:list">;
  expect(cards.map((card) => card.id)).toEqual(["export-card"]);
}, 40_000);
