import type { TaskDetail } from "@shared/tasks";
import { CREWMATE_TAB, goToTab, hasCrewmateTab } from "../cards/taskTabs";
import { editMessageBox } from "../design/core/ComposerField";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { TYPED_AHEAD_MS } from "../plugins/typedAhead";
import { available } from "./focusRecovery";
import { typingTarget } from "./notTypingKeys";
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
 * last answered. The box is judged from this read, not the Tasks panel's
 * board, so the key agrees with the tab strip on screen.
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

type Held = { text: string; enter: boolean; stop: () => void };
let held: Held | undefined;

/**
 * Wraps `enter` so the letters, Backspaces and a closing Enter typed between
 * the reply key and the Crewmate box taking focus reach the box. The tab the
 * key shows is inert until it is ready (`StageEntry`), which can take longer
 * than the 100 ms Talon's chat waits before its words, so without the hold
 * those words reach no field and are lost, and their Enter goes to whatever
 * the window does with an Enter. It works as the panels' typed-ahead hold
 * (../plugins/typedAhead.ts), which hands over letters only; this one also
 * holds the Enter, and presses it in the box once the words are in, so the
 * line still sends. Any other key, a pointer press or focus moved to another
 * field ends the hold and goes where it would have gone. Neither the field
 * that held focus at the key, such as the main message, nor the window's own
 * landing of focus the swap left on an inert control (`landLostFocus`, which
 * puts it in the main message) ends it: the words are the crewmate's. A move
 * counts while the element focused at the key is still usable, or once a
 * focus command such as Go to the main message has asked since the key.
 */
export function withTypedAhead(enter: (field: HTMLElement) => void): (field: HTMLElement) => void {
  held?.stop();
  const hold: Held = { text: "", enter: false, stop: () => {} };
  const before = document.activeElement;
  const request = useShellStore.getState().focusRequest;
  const moved = (focus: Element | null) =>
    focus !== null &&
    focus !== before &&
    typingTarget(focus) &&
    ((before !== null && available(before)) || useShellStore.getState().focusRequest !== request);
  const key = (event: KeyboardEvent) => {
    if (moved(document.activeElement)) {
      listen(false);
      return;
    }
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing;
    if (plain && [...event.key].length === 1) hold.text += event.key;
    else if (plain && event.key === "Backspace" && hold.text !== "")
      hold.text = [...hold.text].slice(0, -1).join("");
    else if (plain && event.key === "Enter" && !event.shiftKey) {
      hold.enter = true;
      listen(false);
    } else if (event.key === "Shift") return;
    else {
      listen(false);
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const listen = (on: boolean) => {
    if (on) {
      window.addEventListener("keydown", key, true);
      window.addEventListener("pointerdown", stopOnPointer, true);
    } else {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", stopOnPointer, true);
    }
  };
  const stopOnPointer = () => listen(false);
  // A box that never takes focus never gets them, so words typed for this
  // key never land in a later box.
  const timer = window.setTimeout(() => hold.stop(), TYPED_AHEAD_MS);
  hold.stop = () => {
    listen(false);
    window.clearTimeout(timer);
    if (held === hold) held = undefined;
  };
  held = hold;
  listen(true);
  return (field) => {
    if (held !== hold) return enter(field);
    hold.stop();
    enter(field);
    if (!(field instanceof HTMLTextAreaElement)) return;
    if (hold.text) editMessageBox(field, hold.text);
    // A frame later, so the box has drawn its words and reads them as sendable.
    if (hold.enter)
      requestAnimationFrame(() =>
        field.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
        ),
      );
  };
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
