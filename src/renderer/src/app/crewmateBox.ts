import type { TaskDetail } from "@shared/tasks";
import { CREWMATE_TAB, goToTab, hasCrewmateTab } from "../cards/taskTabs";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { shownEntry } from "./stack";
import { type ShellState, useShellStore } from "./store";

/**
 * The fork's reach of Go to the card's reply into a task card's Crewmate box
 * (docs/keyboard.md, "Go to the card's reply"), and the field edit behind the
 * two keys that go to a box and clear it. The Browser tab already sends the
 * key to the crewmate's box docked beside its page; this does the same from
 * the task's own card, which upstream refuses as taking no reply.
 */

/** The Crewmate tab's message box inside the shown entry (`CrewmateView`'s Composer). */
export const CREWMATE_TAB_BOX = "[data-task-crewmate] [data-crew-composer] textarea";

/** The window's main message, the field Go to the main message focuses. */
export const MAIN_MESSAGE_FIELD = 'textarea[data-message-field="main-message"]';

/**
 * The shown task's record, as the read its card and Crewmate tab draw from
 * last answered. The Tasks panel's board can lag that read by a push: a key
 * pressed the moment a crewmate starts found the board still saying it had
 * not, and did nothing on a card already showing its Crewmate tab.
 */
type Followed = { taskId: string; detail: TaskDetail | null; stop: () => void };
let followed: Followed | undefined;

/**
 * Holds the shown task's `tasks.detail` read while a task's own card is the
 * shown entry and the switch is on, for as long as the shell lives. The read
 * is shared by request, so beside the card's own reader it costs the core no
 * second read.
 */
export function followShownTask(): () => void {
  const follow = (s: ShellState) => {
    const entry = s.replyKeyCrewmate ? shownEntry(s) : undefined;
    const taskId = entry?.recordTaskId ?? entry?.crewmateTaskId;
    if (followed?.taskId === taskId) return;
    followed?.stop();
    followed = undefined;
    if (!taskId) return;
    const now: Followed = { taskId, detail: null, stop: () => {} };
    now.stop = appReadExecutor().subscribe(
      "tasks.detail",
      { id: taskId },
      {
        onValue: (value) => {
          now.detail = value as TaskDetail;
        },
        // The card says when its record cannot be read; a box not known to be there is not reached.
        onError: () => {},
      },
    );
    followed = now;
  };
  follow(useShellStore.getState());
  const stop = useShellStore.subscribe(follow);
  return () => {
    stop();
    followed?.stop();
    followed = undefined;
  };
}

/**
 * The task whose Crewmate box Go to the card's reply reaches from the shown
 * entry, or null: a task's own card on a record view (Info, Timeline, Cards,
 * Files, Activity) or on its Crewmate tab, while Settings, Keyboard's switch
 * is on and the task's record shows its crewmate started and the task still
 * open - so its Crewmate tab draws a box, which a closed task's does not
 * (`crewStateOf`). A card about a task keeps its own reply, and a Browser tab
 * its docked box.
 */
export function crewmateBoxTask(s: ShellState): string | null {
  if (!s.replyKeyCrewmate) return null;
  const entry = shownEntry(s);
  const taskId = entry?.recordTaskId ?? entry?.crewmateTaskId;
  const detail = taskId !== undefined && followed?.taskId === taskId ? followed.detail : null;
  if (!taskId || !detail || !hasCrewmateTab(detail)) return null;
  return detail.status === "done" || detail.status === "dropped" ? null : taskId;
}

/**
 * Whether the reply key goes to the Crewmate box, showing the Crewmate tab
 * first from a record view. The caller then waits for the box in the entry
 * the store shows, which the swap has already made the Crewmate tab's.
 */
export function toCrewmateTab(): boolean {
  const s = useShellStore.getState();
  const taskId = crewmateBoxTask(s);
  if (!taskId) return false;
  const entry = shownEntry(s);
  // Not by key: the box takes focus, never the strip the swap draws.
  if (entry?.recordTaskId !== undefined)
    goToTab(taskId, CREWMATE_TAB, entry.recordView ?? "info", false);
  return true;
}

/**
 * Puts the caret in `field` and takes its words out as Select All and Delete
 * would, so the field's own change and undo history see one edit and ⌘Z
 * brings them back. A field held while its line sends keeps its words.
 */
export function focusEmptied(field: HTMLElement): void {
  field.focus();
  if (!(field instanceof HTMLTextAreaElement) || field.readOnly || field.value === "") return;
  field.select();
  if (document.execCommand?.("delete")) return;
  field.setRangeText("", 0, field.value.length, "start");
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
