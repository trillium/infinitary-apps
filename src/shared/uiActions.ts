import type { TaskLifecycleOp } from "./taskLifecycleOps";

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
 *   takes `action.<catalog id>`, derived in `uiActionsCatalog.ts`, never written here;
 * - a window command keeps its own id;
 * - every other act (card, task, chat, navigation, and the settings and
 *   device acts the catalog does not hold) is a row below, one id per act,
 *   named `action.<area>.<verb>`.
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
  ["task.fast-path", ["inf:task:fast-path"], "window"],
  ["task.move-computer", ["inf:task:move"], "window"],
  ["browser.control", ["inf:browser:take", "inf:browser:return"], "window"],
  ["project-focus.open", ["inf:settings:layout:set"], "window"],
  ["ambient.toggle", ["inf:settings:appearance:set"], "window"],
  ["whats-new.show", ["inf:release-notes:show"], "window"],
  ["updates.show", ["inf:update:install"], "window"],
  ["updates.later", ["inf:update:later"], "window"],
  ["updates.check", ["inf:update:check"], "window"],
  ["updates.home", ["inf:home-update:install"], "window"],
  ["allowance.recheck", ["inf:quota:refresh"], "window"],
  ["allowance.budget", ["inf:accounts:budget"], "window"],
  ["allowance.reader", ["inf:accounts:allowance-reader"], "window"],
  ["models.check", ["inf:models:check"], "window"],
  ["automation.pause-all", ["inf:automation:pause-all"], "window"],
  ["devices.try-again", ["inf:devices:try-again"], "window"],
  ["action.device.update", ["inf:devices:update"], "input"],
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
  ["action.task.switch-effort", ["inf:task:switch-effort"], "input"],
  ["action.task.use-anyway", ["inf:accounts:use-anyway"], "input"],
  ["action.task.interrupt", ["inf:task:interrupt"], "task:interrupt"],
  ["action.task.browser-stop", ["inf:browser:stop"], "task:browser-stop"],
  ["action.task.browser-reopen", ["inf:browser:reopen"], "task:browser-reopen"],
  ["action.chat.send", ["inf:converse"], "input"],
  ["action.chat.interrupt", ["inf:firstmate:interrupt"], "input"],
  ["action.chat.try-again", ["inf:firstmate:try-again"], "input"],
  ["action.chat.show-everything", [], "control"],
  ["action.chat.attach-file", [], "input"],
  ["action.chat.talk", ["inf:voice:status"], "input"],
  ["action.app.reset", ["inf:app:reset-prepare"], "input"],
  ["action.update.hold", ["inf:update:hold"], "input"],
  ["action.project.suggest-tags", ["inf:projects:suggest-tags"], "input"],
  ["action.runbook.folder", ["inf:runbooks:folder"], "input"],
  ["action.settings.keys", ["inf:settings:keys:set"], "input"],
  ["action.secret.entry", ["inf:secrets:entry"], "input"],
  ["action.secret.enroll", ["inf:secrets:enroll"], "input"],
  ["action.secret.decide", ["inf:secrets:decide"], "input"],
  ["action.secret.keep", ["inf:secrets:keep"], "input"],
  ["action.secret.keep-file", ["inf:secrets:keep-file"], "input"],
  ["action.secret.bring", ["inf:secrets:bring"], "input"],
  ["action.device.add", ["inf:devices:add"], "input"],
  ["action.device.home-at", ["inf:devices:home-at"], "input"],
  ["action.device.push", ["inf:devices:push"], "input"],
  ["action.device.fold", ["inf:devices:fold"], "input"],
  ["action.device.stop-command", ["inf:devices:stop-command"], "input"],
  ["action.device.sign-in", ["inf:devices:sign-in"], "input"],
  ["action.device.sign-out", ["inf:devices:sign-out"], "input"],
  ["action.device.forge-sign-in", ["inf:devices:forge-sign-in"], "input"],
  ["action.device.forge-sign-out", ["inf:devices:forge-sign-out"], "input"],
  ["action.account.install-client", ["inf:auth:install-client"], "input"],
  ["action.account.custom-connect", ["inf:accounts:custom:connect"], "input"],
  ["action.integration.sign-in-again", ["inf:integrations:sign-in-again"], "input"],
  ["action.settings.persistent-reasoning", ["inf:models:reasoning:persistent:set"], "input"],
  ["action.settings.local-orchestrator", ["inf:settings:local-orchestrator:set"], "input"],
  ["action.home.reset", ["inf:home-reset:start"], "input"],
  ["action.browser.remove-sign-in", ["inf:browser:sign-ins:remove"], "input"],
  ["action.browser.remove-all-sign-ins", ["inf:browser:sign-ins:remove-all"], "input"],
  ["action.settings.own-list-remove", ["inf:settings:own-list:remove"], "input"],
  ["action.settings.own-list-join", ["inf:settings:own-list:join"], "input"],
  ["action.settings.web-search-add", ["inf:settings:web-search:add"], "input"],
  ["action.settings.usage-connection-save", ["inf:settings:usage-connection:save"], "input"],
  ["action.settings.claude-token-mint", ["inf:settings:claude-tokens:mint"], "input"],
  ["action.plugin.update", ["inf:plugins:update"], "input"],
  ["action.plugin.settings", ["inf:plugins:settings:change"], "input"],
  ["action.card-link.show-decision", ["inf:card-links:show-decision"], "input"],
  ["action.card-link.show-preview", ["inf:card-links:post-switch"], "input"],
  ["action.card-link.remove-input", ["inf:card-link-input:remove"], "input"],
  ["call.toggle", ["inf:call:start", "inf:call:end"], "window"],
  ["action.card-link.create", ["inf:card-links:create"], "input"],
  ["action.card-link.update", ["inf:card-links:update"], "input"],
  ["action.card-link.end", ["inf:card-links:end"], "input"],
  ["action.local-yes.answer", ["inf:local-yes:answer"], "input"],
  ["action.local-yes.end", ["inf:local-yes:end"], "input"],
  ["action.settings.live-voice", ["inf:settings:live-voice:set"], "input"],
  ["action.settings.voice-service", ["inf:voice-service:set"], "input"],
  ["action.settings.live-voice-key-set", ["inf:live-voice:key:set"], "input"],
  ["action.settings.live-voice-key-remove", ["inf:live-voice:key:remove"], "input"],
  ["action.settings.live-voice-openai-key-set", ["inf:live-voice:openai-key:set"], "input"],
  ["action.settings.live-voice-openai-key-remove", ["inf:live-voice:openai-key:remove"], "input"],
  ["action.settings.sharing-report", ["inf:settings:sharing:report"], "input"],
  ["action.settings.runbooks-apply", ["inf:settings:runbooks:apply"], "input"],
  ["action.settings.project-panels-set", ["inf:settings:project-panels:set"], "input"],
  ["action.settings.project-panels-apply", ["inf:settings:project-panels:apply"], "input"],
  ["action.plugin.allow", ["inf:plugins:allow"], "input"],
  ["action.settings.web-view", ["inf:run-web-view:set"], "input"],
  ["action.settings.web-view-reach", ["inf:run-web-view:reach"], "input"],
  ["action.settings.web-view-keyless", ["inf:run-web-view:keyless"], "input"],
  ["action.settings.leave", [], "control"],
  ["action.settings.open-section", [], "input"],
  ["action.nav.fold-panel", [], "input"],
  ["action.nav.window-control", [], "input"],
];

export const UI_ACTIONS: readonly UiAction[] = ROWS.map(([id, channels, run]) => ({
  id,
  channels,
  run,
}));

const BY_ID = new Map(UI_ACTIONS.map((action) => [action.id, action]));

/** The row of an id; a catalog line's id is `uiActionsCatalog.ts`'s, which a page cannot import because the catalog pulls in the message contract (docs/architecture.md, the page bundle fence). */
export function uiActionOf(id: string): UiAction | undefined {
  return BY_ID.get(id);
}
