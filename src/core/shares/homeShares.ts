import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseCardPictureFileName } from "@shared/cardPictures";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import { type AppPaths, crewmateCardPicturesDir } from "../paths";
import type { CardStore } from "../storage/cardStore";
import type { TaskHead } from "../storage/taskRecords";
import type { TaskService } from "../tasks/taskService";
import { ShareLinks } from "./shareLinks";
import type { SharedCard, ShareReads } from "./shareServer";

/**
 * The home's share links (docs/share-links.md): the store, the listener and
 * the share card, reading the task and card stores as they stand on every
 * request, and the host op the share card's Create link runs.
 */
export function startShareLinks({
  paths,
  tasks,
  cardStore,
  supervisor,
  now,
  port,
}: {
  paths: AppPaths;
  tasks: Pick<TaskService, "heads" | "reportEntries" | "projects">;
  cardStore: Pick<CardStore, "get" | "past" | "head" | "headsForTask">;
  supervisor: Pick<CrewSupervisor, "cards" | "hostOps">;
  now: () => number;
  /** A test's own port; the app asks for `SHARE_LINKS_PORT`. */
  port?: number;
}): ShareLinks {
  const card = (id: string): SharedCard | undefined => {
    const head = cardStore.head(id);
    if (!head) return undefined;
    const past = head.open ? undefined : cardStore.past(id);
    if (past) {
      return {
        id,
        title: past.title,
        open: false,
        at: past.ending.at,
        author: past.author,
        body: past.body,
        ...(past.taskId ? { taskId: past.taskId } : {}),
      };
    }
    const open = cardStore.get(id);
    if (!open) return undefined;
    return {
      id,
      title: open.title,
      open: true,
      at: open.createdAt,
      author: open.author,
      body: open.body,
      ...(open.taskId ? { taskId: open.taskId } : {}),
    };
  };
  const taskOf = (head: TaskHead) => ({ ...head, projectId: head.projectId || null });
  const reads: ShareReads = {
    project: (projectId) => {
      const project = tasks.projects.get(projectId);
      return project ? { id: project.id, key: project.key, name: project.name } : undefined;
    },
    tasks: (projectId) => tasks.heads.headsInProject(projectId).map(taskOf),
    task: (taskId) => {
      const head = tasks.heads.head(taskId);
      return head ? taskOf(head) : undefined;
    },
    cardHeads: (taskId) => cardStore.headsForTask(taskId),
    cardHead: (cardId) => cardStore.head(cardId),
    card,
    thread: (cardId) =>
      supervisor.cards.thread(cardId).messages.map((message) => ({
        who: message.who,
        text: message.text,
        at: message.at,
      })),
    reports: (taskId) =>
      tasks.reportEntries(taskId).map((entry) => ({ at: entry.at, text: entry.text })),
    picture: async (name) => {
      const picture = parseCardPictureFileName(name);
      if (!picture) return undefined;
      return readFile(join(crewmateCardPicturesDir(paths, picture.taskId), picture.fileName)).catch(
        () => undefined,
      );
    },
  };
  const shares = new ShareLinks({
    file: paths.shareLinksFile,
    ...(port !== undefined ? { port } : {}),
    now,
    reads,
    projects: {
      byKey: (key) => tasks.projects.byKey(key),
      get: (id) => tasks.projects.get(id),
    },
    raiseCard: (shareCard) => supervisor.cards.hostCards.raiseHostCard(shareCard),
  });
  supervisor.hostOps.setShareLinks((arg, answers) => shares.create(arg, answers));
  // A kept link answers again after a restart. A listener that cannot start is not fatal here:
  // Copy link starts it again and, failing, says it could not copy the link.
  void shares.sync().catch(() => undefined);
  return shares;
}
