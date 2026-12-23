import type { Core } from "@core/index";
import { displayTaskKey, projectNameParts } from "@shared/taskKeys";

/**
 * A task's key as a phone draws it with Write task keys with project names, which ships on: the window's own drawing
 * (docs/task-keys.md, "On the phone"), for a phone journey to read a card's head and the record against.
 */
export function phoneShownKey(core: Core, taskId: string): string {
  const key = core.services.tasks.get(taskId)?.key ?? "";
  return displayTaskKey(key, projectNameParts(core.services.taskProtocol.board().projects));
}
