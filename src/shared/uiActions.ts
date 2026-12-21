import type { TaskLifecycleOp } from "./cardEffects";

/**
 * How a spoken command id (Cursorless's `executeCommand`, docs/talon-door.md,
 * "Command ids") runs on the card or task under a hat:
 * - `window`: the id is a window command of the catalog or a panel, run as
 *   command search runs it, on the card or task shown first.
 * - `task:<op>`: a move of the task's record (`inf:task:run`).
 * - `task:pin`, `task:interrupt`, `task:browser-stop`, `task:browser-reopen`
 *   and `task:open`: the task's own call.
 * - `input`: an action that needs words, a choice or a file a spoken id does
 *   not carry; its id exists so a word can be tied to it, and it is refused
 *   in words until it can run.
 */
export type UiActionRun =
  | "window"
  | "input"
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
 * tied to. An action with a window command keeps that command's id; the rest
 * take `action.<area>.<verb>`. An id is stable, never renamed or reused.
 * `uiActions.test.ts` refuses a contract channel that is neither here nor in
 * `NOT_AN_ACTION`, so a new action comes with its id.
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
  ["action.card.open-page", ["inf:cards:open-page"], "input"],
  ["action.card.show-past", ["inf:cards:show-past"], "input"],
  ["action.card.toggle-details", [], "input"],
  ["action.card.attach-file", [], "input"],
  ["action.card.view-file", [], "input"],
  ["action.card.save-file", [], "input"],
  ["action.card.open-link", [], "input"],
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
  ["action.chat.show-everything", [], "input"],
  ["action.chat.attach-file", [], "input"],
  ["action.chat.talk", ["inf:voice:status"], "input"],
  ["action.nav.fold-panel", [], "input"],
  ["action.nav.window-control", [], "input"],
  ["action.settings.leave", [], "input"],
  ["action.settings.open-section", [], "input"],
  ["action.settings.appearance", ["inf:settings:appearance:set"], "input"],
  ["action.settings.firstmate-model", ["inf:settings:firstmate-model:set"], "input"],
  ["action.settings.firstmate-account", ["inf:settings:firstmate-account:set"], "input"],
  ["action.settings.notifications", ["inf:settings:notifications:set"], "input"],
  ["action.settings.dictation", ["inf:settings:dictation:set"], "input"],
  ["action.settings.presence", ["inf:presence:set"], "input"],
  ["action.settings.crew-actions", ["inf:settings:crew-actions:set"], "input"],
  ["action.settings.cost-limit", ["inf:settings:cost-limit:set"], "input"],
  ["action.settings.panels", ["inf:settings:panels:set"], "input"],
  ["action.settings.layout", ["inf:settings:layout:set"], "input"],
  ["action.settings.update-channel", ["inf:update:channel"], "input"],
  ["action.settings.hats", ["inf:settings:hats:set"], "input"],
  ["action.settings.keys", ["inf:settings:keys:set"], "input"],
  ["action.settings.sharing", ["inf:settings:sharing:set"], "input"],
  ["action.account.add", ["inf:accounts:add"], "input"],
  ["action.account.set-enabled", ["inf:accounts:set-enabled"], "input"],
  ["action.account.remove", ["inf:accounts:remove"], "input"],
  ["action.model.slots", ["inf:models:slots:set"], "input"],
  ["action.model.speed", ["inf:models:speed:set"], "input"],
  ["action.model.reasoning", ["inf:models:reasoning:set"], "input"],
  ["action.decisions.use", ["inf:decisions:use:set"], "input"],
  ["action.project.add", ["inf:repos:setup"], "input"],
  ["action.project.configure", ["inf:repos:configure"], "input"],
  ["action.project.rename", ["inf:projects:rename"], "input"],
  ["action.project.tags", ["inf:projects:tags"], "input"],
  ["action.project.remove", ["inf:repos:remove"], "input"],
  ["action.runbook.set", ["inf:settings:runbooks:set"], "input"],
  ["action.automation.save", ["inf:automation:save"], "input"],
  ["action.automation.state", ["inf:automation:state"], "input"],
  ["action.automation.delete", ["inf:automation:delete"], "input"],
  ["action.integration.sign-in", ["inf:integrations:sign-in"], "input"],
  ["action.integration.rule", ["inf:integrations:rule"], "input"],
  ["action.integration.remove", ["inf:integrations:remove"], "input"],
  ["action.secret.entry", ["inf:secrets:entry"], "input"],
  ["action.device.invite", ["inf:devices:invite"], "input"],
  ["action.device.set-ability", ["inf:devices:set-ability"], "input"],
  ["action.device.remove", ["inf:devices:remove"], "input"],
  ["action.app.reset", ["inf:app:reset-prepare"], "input"],
];

export const UI_ACTIONS: readonly UiAction[] = ROWS.map(([id, channels, run]) => ({
  id,
  channels,
  run,
}));

const BY_ID = new Map(UI_ACTIONS.map((action) => [action.id, action]));

export function uiActionOf(id: string): UiAction | undefined {
  return BY_ID.get(id);
}

/** The ids that are not window commands: the ones this table alone runs or refuses. */
export function isActionId(id: string): boolean {
  return id.startsWith("action.") && BY_ID.has(id);
}
