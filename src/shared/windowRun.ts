import { z } from "zod";
import { shellEffectSchema } from "./cards";
import { hostActSchema } from "./fork_hostActs";
import { type CommandId, commandEntry, isPanelCommandId, type PanelCommand } from "./keyboard";

/**
 * A window command run or listed from outside the window, by `infinitary-axi
 * window` (docs/axi-commands.md, "Infinitary from your terminal"): the same commands
 * command search lists, asked of this computer's window as a window ask
 * (`windowAsks.ts`) and answered by the shell page, which alone knows what
 * the window shows.
 */
export const windowRunAskSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("run"),
    command: z.string().min(1).max(128),
    /** Bring the window to the front before it runs, as `window run --front` asks. */
    front: z.boolean().optional(),
    /** What a command that takes one goes to: a card's id, a task's key or a panel's id (`WINDOW_TARGETS`). */
    target: z.string().min(1).max(256).optional(),
    /**
     * The web view's page last used (`browser`) or one page by its id, or one window by its id,
     * rather than this computer's window (`page-screens.md`).
     */
    screen: z.string().min(1).max(80).optional(),
    /** Say which card button the command would press, and press nothing (`WINDOW_PRESS_COMMANDS`). */
    dry: z.boolean().optional(),
  }),
  z.strictObject({ kind: z.literal("list"), screen: z.string().min(1).max(80).optional() }),
  /**
   * Do what a connected program's press opens, or with no effect say whether the window is there to;
   * `host` is an act of the window's own program an admin program asked for (`fork_hostActs.ts`).
   */
  z.strictObject({
    kind: z.literal("open"),
    effect: shellEffectSchema.optional(),
    host: hostActSchema.optional(),
  }),
  /** A request of Talon's command client, read from the command server's folder (docs/talon-door.md). */
  z.strictObject({
    kind: z.literal("command-server"),
    commandId: z.string().min(1).max(256),
    args: z.array(z.json()).max(64),
    /** What the clipboard held when the request began, which only a paste reads; the window never reads it on its own. */
    clipboard: z.string().max(100_000).optional(),
    /** The version of Talon's phrase-start signal when the request began, or none when the client sends none. */
    prePhrase: z.string().max(64).nullable().optional(),
  }),
]);
export type WindowRunAsk = z.infer<typeof windowRunAskSchema>;

/**
 * The commands that go to one place and what that place is named by: the
 * window opens its picker for one run with no target, and goes straight to
 * the named place when `window run --target` gives it.
 */
export const WINDOW_TARGETS = {
  "cards.go-to": "card",
  "tasks.go-to": "task",
  "panels.go-to": "panel",
} as const satisfies Partial<Record<CommandId, string>>;
export type WindowTargetKind = (typeof WINDOW_TARGETS)[keyof typeof WINDOW_TARGETS];

export function windowTargetOf(id: string): WindowTargetKind | undefined {
  return Object.hasOwn(WINDOW_TARGETS, id)
    ? WINDOW_TARGETS[id as keyof typeof WINDOW_TARGETS]
    : undefined;
}

/**
 * The commands that press a card's button. A connected program asks the
 * window which button one would press, then presses it as `choose` does, so
 * the consent the button asks for is checked (docs/connector.md, "Consents").
 */
export const WINDOW_PRESS_COMMANDS: readonly string[] = [
  "cards.done",
  "cards.decline",
  "cards.choice-1",
  "cards.choice-2",
  "cards.choice-3",
  "cards.choice-4",
];

/**
 * The commands that change the window's Size, which a connected program may
 * run only while Let programs zoom your windows is on, as its `zoom` tool
 * (docs/screens.md, "Zoom").
 */
export const WINDOW_SIZE_COMMANDS: readonly string[] = [
  "size.larger",
  "size.smaller",
  "size.reset",
];

/**
 * The contract change that adds screens and targets to a run, and the
 * connector's `commands` ability (`src/shared/contract-changes/window-run-screens.md`).
 */
export const WINDOW_RUN_SCREENS_CHANGE = "window-run-screens";

/**
 * The contract change a phone lists once it answers `inf:window:run` and
 * `inf:window:commands` for the commands its own screens have
 * (`src/shared/contract-changes/window-run-phone.md`); the first mate asks a
 * phone only when it lists this, never on `window-run-screens` alone.
 */
export const WINDOW_RUN_PHONE_CHANGE = "window-run-phone";

/**
 * The screen an outside run or list is for (`window run --on`): `here` is
 * this computer's window, `browser` the web view's page last used,
 * `iphone` the one phone or `phone:<name>` a named one, and any other word
 * a computer by its name.
 */
export const windowScreenSchema = z.string().min(1).max(80);
export const HERE_SCREEN = "here";
export const BROWSER_SCREEN = "browser";
export const IPHONE_SCREEN = "iphone";
export const PHONE_SCREEN_PREFIX = "phone:";
/** A window's screen id starts with this (`screenIdOfWindow`); a page's with `PAGE_SCREEN_PREFIX`. */
export const WINDOW_SCREEN_PREFIX = "window-";

/** One ask on its way to the shell page (`inf:keyboard:run-asked`); its answer names the id. */
export const windowRunAskedSchema = z.strictObject({
  id: z.string().min(1).max(64),
  ask: windowRunAskSchema,
});
export type WindowRunAsked = z.infer<typeof windowRunAskedSchema>;

/** What a command's run came to: whether it ran, and in words why not. */
export const windowRunResultSchema = z.strictObject({
  ran: z.boolean(),
  message: z.string().max(400),
  /**
   * Why a run that did not happen did not, when it is the caller's mistake
   * or the screen's absence rather than the screen's own refusal:
   * `unknown` is an id or target no screen has (exit 2), `closed` a screen
   * with no live connection.
   */
  why: z.enum(["unknown", "closed"]).optional(),
  /** What a command of Talon's command client returned, when it returns one. */
  value: z.json().optional(),
  /** Notes beside a run that went ahead, which Talon's client prints. */
  warnings: z.array(z.string().max(400)).max(8).optional(),
  /** The button a dry run would press: its card, and its id, or none for a note's own Done. */
  press: z
    .strictObject({ card: z.string().min(1).max(128), action: z.string().max(128).optional() })
    .optional(),
});
export type WindowRunResult = z.infer<typeof windowRunResultSchema>;

/** One command the window would run now or refuses now, as command search lists it. */
export const windowCommandRowSchema = z.strictObject({
  id: z.string().min(1).max(128),
  label: z.string().max(200),
  /** The title of the panel a panel's command is listed under. */
  panel: z.string().max(200).optional(),
  /** Why it cannot run now, in the window's words; absent when it can. */
  refusal: z.string().max(400).optional(),
  /** The keys the screen gives it, as it writes them; none for a screen without keys. */
  keys: z.array(z.string().max(40)).max(8).optional(),
  /** What it goes to when `window run --target` names one. */
  takes: z.enum(["card", "task", "panel"]).optional(),
});
export type WindowCommandRow = z.infer<typeof windowCommandRowSchema>;

export const windowCommandsSchema = z.strictObject({
  commands: z.array(windowCommandRowSchema).max(2000),
  /** Said by the core, never a screen, when `--on` names no screen: the caller's mistake (exit 2). */
  unknownScreen: z.string().max(400).optional(),
});
export type WindowCommands = z.infer<typeof windowCommandsSchema>;

/** The page's answer to one ask: a run's result, or the list. */
export const windowRunAnswerSchema = z.union([windowRunResultSchema, windowCommandsSchema]);
export type WindowRunAnswer = z.infer<typeof windowRunAnswerSchema>;

/** How long the main process waits for the shell page to answer one ask. */
export const WINDOW_RUN_WAIT_MS = 5_000;

// i18n-exempt: the answer of a Talon command while Cursorless is off, read where Talon prints it
export const CURSORLESS_OFF_WORDS = "Cursorless is off: turn it on in Settings, Keyboard";

// i18n-exempt: answers of `infinitary-axi window`, read in a terminal or by a script, never in the window
export const WINDOW_RUN_WORDS = {
  unknown: (id: string) =>
    `${id} is not a window command. window commands lists the ones window run takes.`,
  takesNoTarget: (id: string) => `${id} goes nowhere by name, so it takes no --target.`,
  noTarget: (kind: WindowTargetKind, target: string) =>
    `No ${kind} is named ${target}. window run goes to one by its ${TARGET_NAMES[kind]}.`,
  notOpen: (screen: string) => `Infinitary is not open on ${screen}.`,
  notReached: (screen: string) =>
    `Infinitary is not open on ${screen}, or the window there is from before it could be asked this.`,
  severalPhones: (screen: string) =>
    `More than one phone is connected, so ${screen} is not one: use phone:<name>.`,
  severalNamed: (screen: string) =>
    `More than one computer or phone is named ${screen}, so it is not one screen. Give one another name in Settings, Devices.`,
  noScreen: (screen: string) =>
    `${screen} is not a screen: use here, a computer's name, iphone, phone:<name>, browser, or the id of a window or page that screens lists.`,
  watchOnly: (id: string) =>
    `${id} presses or changes something, and this browser page only watches. Open it with full reach, or run it on another screen.`,
  notAPress: (id: string) =>
    `${id} presses no card button, so a dry run says nothing and runs nothing.`,
  wouldPress: "would press",
  noPage: "Infinitary's window has no page to run it in now. Open the window, then try again.",
  showsAnother:
    "Infinitary's window there is showing another first mate, and it never switches by itself.",
  noBrowser: "No browser page is connected to Infinitary's web view now.",
  noAnswer: "Infinitary's window did not answer in time, so the command may or may not have run.",
  notRun: (id: string) => `${id} could not run just now, so nothing was done. Try again.`,
  ran: "ran",
} as const;

const TARGET_NAMES: Record<WindowTargetKind, string> = {
  card: "id",
  task: "key",
  panel: "id",
};

/**
 * What a phone does for a window command (`window-run-phone.md`): each action
 * is a move the phone already makes through its own links and buttons. The
 * phone apps read this table, generated into their kits, so neither copies an
 * id; a command not here answers `PHONE_RUN_WORDS.notOnPhone`.
 */
export const PHONE_WINDOW_ACTIONS = [
  "next-card",
  "previous-card",
  "go-to-card",
  "go-to-task",
  "show-info",
  "show-cards",
  "show-files",
  "show-activity",
  "show-crewmate",
  "next-tab",
  "previous-tab",
  "message-box",
  "done",
  "decline",
] as const;
export type PhoneWindowAction = (typeof PHONE_WINDOW_ACTIONS)[number];

/** `android` is false for what only the iPhone's screens have: tasks, their record's tabs and the message box. */
export const PHONE_WINDOW_COMMANDS = {
  "cards.next": { does: "next-card", android: true },
  "cards.previous": { does: "previous-card", android: true },
  "cards.go-to": { does: "go-to-card", android: true },
  "tasks.go-to": { does: "go-to-task", android: false },
  "cards.show-info": { does: "show-info", android: false },
  "cards.show-cards": { does: "show-cards", android: false },
  "cards.show-files": { does: "show-files", android: false },
  "cards.show-activity": { does: "show-activity", android: false },
  "cards.show-crewmate": { does: "show-crewmate", android: false },
  "cards.next-tab": { does: "next-tab", android: false },
  "cards.previous-tab": { does: "previous-tab", android: false },
  "focus.main-message": { does: "message-box", android: false },
  "cards.done": { does: "done", android: true },
  "cards.decline": { does: "decline", android: true },
} as const satisfies Partial<Record<CommandId, { does: PhoneWindowAction; android: boolean }>>;

/**
 * The phone's own answers, read in a terminal, so they stay English like
 * `WINDOW_RUN_WORDS`. `{name}` marks what a phone fills in; the phone apps
 * read these from their generated kit.
 */
// i18n-exempt: answers of `infinitary-axi window`, read in a terminal or by a script, never in the window
export const PHONE_RUN_WORDS = {
  notOnPhone: "{command} is not on the phone.",
  needsTarget: "{command} needs --target on the phone, {what}.",
  targetCard: "a card's id",
  targetTask: "a task's key",
  noTarget: WINDOW_RUN_WORDS.noTarget("card", "{target}"),
  noTask: WINDOW_RUN_WORDS.noTarget("task", "{target}"),
  notOnHome: "{target} is not on the phone's Home now, so it cannot be shown.",
  noCardShown: "No card is shown on the phone.",
  noOtherCard: "No other card is open on the phone.",
  noRecord: "No task's record is shown on the phone.",
  noTab: "The task shown has no {tab} tab.",
  noButton: "The card shown has no {button} button.",
  noMessageBox: "The message box is not on the phone's screen now.",
  outOfReach: "The phone is out of reach of its computer, so it cannot press a card's button.",
  busy: "The phone is sending a change, so it cannot press a card's button yet.",
} as const;

/**
 * Why a command is not one `window run` takes, or null: every command the
 * keyboard catalog lists and every panel's command runs from outside, as
 * pressing its key or choosing it in command search would (docs/keyboard.md,
 * "From outside the window"). What may not run right now is the screen's
 * own refusal, said by the screen. The core asks this without `panels` and
 * lets a panel's id through, since only the window knows which panels it
 * installed; the window asks it again with them.
 */
export function windowRunRefusal(id: string, panels?: readonly PanelCommand[]): string | null {
  if (isPanelCommandId(id) && !panels) return null;
  return commandEntry(id, panels) === undefined ? WINDOW_RUN_WORDS.unknown(id) : null;
}
