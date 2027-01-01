import { randomUUID } from "node:crypto";
import { type AttachmentRef, attachmentRefSchema } from "@shared/attachments";
import type { TurnImage } from "@shared/cards";
import { z } from "zod";
import { keepImages } from "../attachments";
import type { TaskEvent } from "../storage/taskEventStore";
import type { TaskService } from "./taskService";

/**
 * Fork: the pictures a connected program's `new_task` came with
 * (docs/connector.md, "Pictures"). No message of the captain's carries them,
 * so the task itself keeps their copies, on a note of its own record, where
 * `TaskCapture.pictures` reads them: a start that waits, fails or runs after
 * a relaunch then briefs the crewmate with them all the same.
 */

const kept = z.array(attachmentRefSchema);

export function keepProgramPictures(
  tasks: Pick<TaskService, "note">,
  taskId: string,
  images: readonly TurnImage[],
): void {
  const pictures = keepImages(randomUUID(), images);
  // i18n-exempt: the fork's own timeline line, in English as the fork's words are
  const line = `The program that started this task sent it with pictures: ${pictures.length}.`;
  tasks.note(taskId, line, {
    news: false,
    // A long timeline folds its old notes, and this one is the task's only hold on its pictures.
    data: { programPictures: pictures, journal: true },
  });
}

/** The pictures a `note` event keeps, none for any other note. */
export function programPicturesOf(event: Pick<TaskEvent, "data">): AttachmentRef[] {
  const read = kept.safeParse(event.data?.programPictures);
  return read.success ? read.data : [];
}
