import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clientCopyExport } from "../../src/core/clientCopy/export";
import { appPathsFor } from "../../src/core/paths";
import { CardStore } from "../../src/core/storage/cardStore";
import { openInMemoryDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { clientCopyStyle } from "../../src/main/host/clientCopyStyle";
import { bandedPng, storeCardWithPictures } from "./browserCardPictures";
import type { ClientCopyCard } from "./browserProvided";

/**
 * One project's client copy page as a crewmate's export makes it
 * (docs/client-copy.md): each card's pictures written into a working copy and
 * verified by the core, the card stored and closed in a real card store, and
 * the page drawn by the host's own export with the app's own look. A browser
 * command runs it (./browserCommands.ts), since the page's script hash and
 * the stores are Node's.
 */
export async function clientCopyPage(cards: ClientCopyCard[]): Promise<string> {
  const home = mkdtempSync(join(tmpdir(), "infinitary-client-copy-"));
  const db = openInMemoryDatabase();
  try {
    const tasks = new TaskService({ db, strict: true });
    tasks.projects.ensureForRepo({ id: "portage", name: "Portage Forward" });
    seedTask(tasks, { id: "t1", title: "Booking form", repoId: "portage", status: "running" });
    const store = new CardStore(db);
    for (const [index, card] of cards.entries()) {
      const id = `c${index + 1}`;
      await storeCardWithPictures(
        db,
        home,
        {
          id,
          taskId: "t1",
          author: "crewmate",
          priority: 0,
          title: card.title,
          meta: "",
          body: card.body,
          actions: [{ id: "go", label: "Go ahead" }],
          status: "ready",
          createdAt: index + 1,
        },
        card.pictures.map((picture) => ({ path: picture.path, bytes: bandedPng(picture) })),
      );
      store.resolve(id, "go");
    }
    const page = await clientCopyExport({
      tasks,
      cards: store,
      paths: appPathsFor(home),
      style: clientCopyStyle,
    }).page({ project: "Portage Forward" });
    if (page.html === undefined) throw new Error(`The export refused the page: ${page.text}`);
    return page.html;
  } finally {
    db.close();
    rmSync(home, { recursive: true, force: true });
  }
}
