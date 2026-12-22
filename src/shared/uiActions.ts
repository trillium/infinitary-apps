import { ACTIONS, type ActionName } from "./actions";
import type { TaskLifecycleOp } from "./cardEffects";

/**
 * How a spoken command id (Cursorless's `executeCommand`, docs/talon-door.md,
 * "Command ids") runs on the card or task under a hat:
 * - `window`: the id is a window command of the catalog or a panel, run as
 *   command search runs it, on the card or task shown first.
 * - `task:<op>`: a move of the task's record (`inf:task:run`).
 * - `task:pin`, `task:interrupt`, `task:browser-stop`, `task:browser-reopen`
 *   and `task:open`: the task's own call.
 * - `card:open-page` and `card:toggle-details`: the card's own page, and the
 *   section under the hat, which need nothing but the hat's target.
 * - `control`: a control the page draws where it is; its id exists so a word
 *   can be tied to it, and the word is refused in words that point at the
 *   control's own hat.
 * - `input`: an action that needs words, a choice or a file a spoken id does
 *   not carry; its id exists so a word can be tied to it, and it is refused
 *   in words until it can run.
 */
export type UiActionRun =
  | "window"
  | "input"
  | "control"
  | "card:open-page"
  | "card:toggle-details"
  | "task:open"
  | "task:pin"
  | "task:interrupt"
  | "task:browser-stop"
  | "task:browser-reopen"
  | `task:${TaskLifecycleOp}`;

/** An action a person takes in the window, with the contract channels it calls and how an id runs it. */
export type UiAction = { id: string; channels: readonly string[]; run: UiActionRun };

/**
 * Every action a person takes in the window has a command id a word can be
 * tied to, and an id is stable, never renamed or reused:
 * - a setting or act of the app action catalog (`src/shared/actions.ts`)
 *   takes `action.<catalog id>`, derived in `uiActionOf`, never written here;
 * - a window command keeps its own id;
 * - the card, task and chat acts the catalog does not hold are the rows
 *   below, one id per act, named `action.<area>.<verb>`.
 * `uiActions.test.ts` refuses a contract channel that has none of these and
 * is not in `NOT_AN_ACTION`, so a new action comes with its id.
 */
const ROWS: readonly (readonly [string, readonly string[], UiActionRun])[] = [
  ["cards.choice-1", ["inf:cards:act"], "window"],
  ["cards.done", ["inf:cards:note-done"], "window"],
  ["cards.minimize", ["inf:cards:close"], "window"],
  ["cards.minimize-all", ["inf:cards:minimize"], "window"],
  ["cards.snooze-hour", ["inf:cards:snooze"], "window"],
  ["cards.maximize", ["inf:settings:appearance:set"], "window"],
  ["cards.view", ["inf:settings:appearance:set"], "window"],
  ["task.close-done", ["inf:task:close-done"], "window"],
  ["task.edit-tags", ["inf:task:tags"], "window"],
  ["task.move-computer", ["inf:task:move"], "window"],
  ["browser.control", ["inf:browser:take", "inf:browser:return"], "window"],
  ["project-focus.open", ["inf:settings:layout:set"], "window"],
  ["crew-grouping.toggle", ["inf:settings:crew-grouping:set"], "window"],
  ["ambient.toggle", ["inf:settings:appearance:set"], "window"],
  ["whats-new.show", ["inf:release-notes:show"], "window"],
  ["updates.now", ["inf:update:install"], "window"],
  ["updates.later", ["inf:update:later"], "window"],
  ["updates.check", ["inf:update:check"], "window"],
  ["updates.home", ["inf:home-update:install"], "window"],
  ["allowance.recheck", ["inf:quota:refresh"], "window"],
  ["allowance.budget", ["inf:accounts:budget"], "window"],
  ["allowance.reader", ["inf:accounts:allowance-reader"], "window"],
  ["models.check", ["inf:models:check"], "window"],
  ["automation.pause-all", ["inf:automation:pause-all"], "window"],
  ["devices.try-again", ["inf:devices:try-again"], "window"],
  ["devices.update-now", ["inf:devices:update"], "window"],
  ["message.take-back", ["inf:conversation:take-back"], "window"],
  ["first-mates.open", [], "window"],
  ["runbooks.open-folder", [], "window"],
  ["projects.move-from-firstmate", [], "window"],
  ["size.larger", ["inf:settings:appearance:set"], "window"],
  ["action.card.pick-answer", ["inf:cards:draft"], "input"],
  ["action.card.type-reply", ["inf:cards:drafts"], "input"],
  ["action.card.send-reply", ["inf:cards:reply"], "input"],
  ["action.card.open-page", ["inf:cards:open-page"], "card:open-page"],
  ["action.card.show-past", ["inf:cards:show-past"], "input"],
  ["action.card.toggle-details", [], "card:toggle-details"],
  ["action.card.attach-file", [], "input"],
  ["action.card.view-file", [], "input"],
  ["action.card.save-file", [], "input"],
  ["action.card.open-link", [], "control"],
  ["action.task.open-record", ["inf:tasks:opened"], "task:open"],
  ["action.task.start", ["inf:task:run"], "task:start-task"],
  ["action.task.start-again", [], "task:start-again"],
  ["action.task.continue", [], "task:continue-task"],
  ["action.task.queue", [], "task:queue-task"],
  ["action.task.unqueue", [], "task:unqueue-task"],
  ["action.task.drop", [], "task:drop-task"],
  ["action.task.stop", [], "task:stop-task"],
  ["action.task.dismiss-question", [], "task:dismiss-question"],
  ["action.task.show-card", [], "task:show-card"],
  ["action.task.pin", ["inf:task:pin"], "task:pin"],
  ["action.task.steer", ["inf:task:steer"], "input"],
  ["action.task.interrupt", ["inf:task:interrupt"], "task:interrupt"],
  ["action.task.browser-stop", ["inf:browser:stop"], "task:browser-stop"],
  ["action.task.browser-reopen", ["inf:browser:reopen"], "task:browser-reopen"],
  ["action.chat.send", ["inf:converse"], "input"],
  ["action.chat.show-everything", [], "control"],
  ["action.chat.attach-file", [], "input"],
  ["action.chat.talk", ["inf:voice:status"], "input"],
];

export const UI_ACTIONS: readonly UiAction[] = ROWS.map(([id, channels, run]) => ({
  id,
  channels,
  run,
}));

const BY_ID = new Map(UI_ACTIONS.map((action) => [action.id, action]));

/** A catalog line is an action that needs a value or a choice, so it is refused in words until it can run. */
export const CATALOG_UI_ACTIONS: readonly UiAction[] = (Object.keys(ACTIONS) as ActionName[]).map(
  (name) => ({
    id: `action.${name}`,
    channels: [ACTIONS[name].change, ...(ACTIONS[name].channels ?? [])].flatMap((channel) =>
      channel ? [channel] : [],
    ),
    run: "input",
  }),
);

const CATALOG_BY_ID = new Map(CATALOG_UI_ACTIONS.map((action) => [action.id, action]));

export function uiActionOf(id: string): UiAction | undefined {
  return BY_ID.get(id) ?? CATALOG_BY_ID.get(id);
}
