import {
  type FoldedInto16,
  hasSince16,
  readsEndedCards,
  readsSeenUpdate,
} from "@shared/contractFeatures";
import { isPhoneSystem } from "@shared/devices";
import {
  ALLOW_EVERYTHING_CHANGE,
  ALLOW_EVERYTHING_UNREAD,
  AMBIENT_AWAY,
  AMBIENT_MUSIC,
  AMBIENT_OWN_STYLES,
  AMBIENT_OWN_STYLES_UNCAPPED,
  AMBIENT_PAUSE,
  AMBIENT_STYLE,
  ANDROID_SYSTEM,
  ANSWER_PAGE_CHANGE,
  ANSWER_PAGE_UNREAD,
  ASK_ON_REFUSAL_CHANGE,
  ASK_ON_REFUSAL_UNREAD,
  BROWSER_ANY_DEVICE,
  BROWSER_ANY_DEVICE_UNREAD,
  BROWSER_CALLER_UNREAD,
  BROWSER_DOOR_FIREWALL,
  BROWSER_DOOR_TAILNET,
  BUILD_CONTENTS,
  CARD_ANSWER_SKIPPED,
  CARD_ANSWERED_BY_CREWMATE,
  CARD_APP_NOTE,
  CARD_ASKED_REPLIED,
  CARD_BACK,
  CARD_ENDED_BY_APP,
  CARD_FILE_KIND,
  CARD_HAS_THREAD,
  CARD_LIVE_READS,
  CARD_MINI_MAP,
  CARD_MINI_MAP_WIDENS,
  CARD_NOTE_PLACES,
  CARD_PROJECTS,
  CARD_SCREEN_STEP,
  CARD_SNOOZE,
  CARD_VIEW,
  CARD_VOICE_PRESSES,
  CARDS_ROOM,
  type CardReads,
  CHAT_BESIDE,
  CHOICE_LEAVES_AT_ONCE,
  CLIENT_PROJECT_CHANGE,
  CLIENT_PROJECT_UNREAD,
  CLOUD_INTEGRATION,
  CLOUD_UNREAD,
  COLOR_THEME,
  COMMANDS_ABILITY_UNREAD,
  COMMANDS_CHANGE,
  COMPUTER_AWAKE,
  COMPUTER_LINKS,
  COMPUTER_RESTARTING,
  COMPUTER_TAILNET,
  COMPUTER_UPDATING,
  COMPUTER_WORK_HOURS,
  CONNECTOR_ADMIN_CHANGE,
  CREW_FINISHES_DECLARED,
  CREW_GROUPING,
  CREW_GROUPING_NONE,
  CREW_GROUPING_NONE_UNREAD,
  CREW_LABELS,
  CURSORLESS_CARD_CURSOR,
  DEVICE_ADDS_BY_ADDRESS,
  DEVICE_SAVED_NAMES,
  DISCORD_INTEGRATION,
  DISCORD_UNREAD,
  EVERY_BUTTON_CHANGE,
  EVERY_BUTTON_UNREAD,
  FAST_PATH_PRESSES,
  FIRSTMATE_CARD_EFFORT,
  FORGE_ACCOUNT_ADDRESS,
  FORGE_ACCOUNTS,
  FORGE_ACCOUNTS_UNREAD,
  FORGE_COMMIT_IDENTITY,
  FSEVENTSD_AUTO_RESTART,
  FSEVENTSD_RESOURCE_READING,
  GOOGLE_ACCOUNTS,
  GOOGLE_ACCOUNTS_UNREAD,
  HATS_EMPTY_BOX_ANSWERS,
  HATS_EMPTY_BOX_UNREAD,
  HATS_LINE_HEIGHT,
  HATS_STABILITY,
  HATS_STABILITY_UNREAD,
  HOME_ADDED_ADDRESSES,
  INTEGRATION_RUNS_AT,
  INTEGRATION_USE_ON,
  INTEGRATION_USE_ON_FIELDS,
  JUST_HANDLE_IT,
  LOAD_SCHEDULER,
  MAGAZINE_COLUMNS,
  MCP_COMMAND_EDIT,
  MCP_OWN_APP_TOKEN_HOST,
  MERGE_CARD_FILES,
  NEW_OPENS_CARDS,
  NEXT_TAB_FOLLOWS_VIEW,
  OWN_CHOICES_UNREAD,
  OWN_COLOR_THEMES,
  PACKAGE_INSTALL_ORDER,
  PACKAGE_INSTALL_ORDER_FIELDS,
  PACKAGE_KEPT_COPY,
  PANEL_OFFERS,
  PANEL_OFFERS_UNREAD,
  PHONE_TAILSCALE,
  PLAN_STEPS_IN_BODY,
  PRIVATE_DETAILS_SHOWN,
  READ_CARDS_ALOUD,
  REMOTE_ALLOW_LIST,
  REQUIRED_BUILD_NAMES,
  REVISION_LINK_SAID,
  SCREENS_ABILITY_UNREAD,
  SCREENS_CHANGE,
  SEND_OPENS_CONVERSATION,
  SENT_FILES,
  SENT_PICTURES,
  SETTINGS_CURRENT,
  SIDE_BY_SIDE_VIEWS,
  SIGN_IN_ATTEMPTS,
  SIZES_BELOW_100,
  SMALLER_SIZES,
  SYSTEM_PACKAGE_HELLO,
  TASK_KEY_NAMES,
  THEME_LOOKS,
  THEME_LOOKS_UNREAD,
  THREAD_LINE_SAID,
  TRADEOFF_CHART,
  UPDATE_LET_GO_CHANGE,
  USAGE_WRAPPED_CHOICES,
  USAGE_WRAPPED_OPENED,
  WINDOW_TITLE_NAMES_VIEW,
  WORK_JOINS_HOME,
  WORK_UPDATE_SAVING,
  X_INTEGRATION,
  ZEN_MODE,
} from "./cardCompatibility";
import { listsChange } from "./contractChanges";
import { DEVICE_ABILITIES_CHANGE } from "./controlOff";
import { CARD_SCREEN_STEP_INPUT } from "./fork_screenStepInput";
import { readsConnector } from "./taskAllow";

/**
 * The additions major 16 folded in that a home and a view still check of
 * each other by their historical names (`hasSince16`,
 * src/shared/contractFeatures.ts): a view within its floor may be on major
 * 15, and so may the home a view on this major meets.
 */

/** One rule for every view: a home answers it every request whose reach is `views`. */
export const EVERY_VIEW_ASKS = "every-view-asks" satisfies FoldedInto16;

/** A view asks the home's computers, phones and Knowledge. */
export const DEVICES_FROM_A_VIEW = "devices-from-a-view" satisfies FoldedInto16;

/**
 * Any view asks every request of a task's browser, and the home sends its
 * pictures as `live` frames.
 */
export const BROWSER_FROM_ANY_VIEW = "browser-from-any-view" satisfies FoldedInto16;

/** A view draws the captain's panels from the home's own files. */
export const PANELS_IN_EVERY_WINDOW = "panels-in-every-window" satisfies FoldedInto16;

/**
 * Streamed reply pieces and tool starts and ends go to a view as `live`
 * frames, outside the numbering, and to a phone not at all.
 */
export const STREAMED_EVENTS_LIVE = "streamed-events-live" satisfies FoldedInto16;

/**
 * The computers' live processor and memory readings go to a view as `live`
 * frames, outside the numbering, and to a phone not at all.
 */
export const COMPUTER_READINGS_LIVE = "computer-readings-live" satisfies FoldedInto16;

/** What a view's hello says of what it reads: its contract, its system and the changes it lists. */
export type ViewHello = { protocolVersion: string; system?: string; changes?: readonly string[] };

/**
 * Whether a view has an addition major 16 folded in. A computer that speaks
 * that major has every one, and an older one within the floor has what its
 * hello lists by name. A phone has only what its hello lists, whatever it
 * speaks, because it lists what it draws.
 */
export function viewHas(hello: ViewHello, name: FoldedInto16): boolean {
  return isPhoneSystem(hello.system)
    ? (hello.changes?.includes(name) ?? false)
    : hasSince16(hello.protocolVersion, hello.changes, name);
}

/** Which card fields a view's first frame says its decoder reads. */
export function cardReadsFor(hello: ViewHello): CardReads {
  return {
    updates: isPhoneSystem(hello.system) || readsSeenUpdate(hello.protocolVersion, hello.changes),
    ended: isPhoneSystem(hello.system) || readsEndedCards(hello.protocolVersion, hello.changes),
    // An older desktop reads who ended a card as a closed set; a phone reads the line alone.
    endedByApp: isPhoneSystem(hello.system) || listsChange(hello.changes, CARD_ENDED_BY_APP),
    // A view that has typed notes draws them, a phone that lists them included; one without reads plain lines.
    annotations: viewHas(hello, "card-annotations"),
    // An older desktop reads a card strictly; a phone ignores the field and draws no Save.
    files: isPhoneSystem(hello.system) || viewHas(hello, "card-files"),
    // An older desktop reads a card's file strictly; a phone ignores the origin.
    fileOrigins: isPhoneSystem(hello.system) || listsChange(hello.changes, MERGE_CARD_FILES),
    // An older desktop reads a card's file strictly; a phone ignores the kind.
    fileKinds: isPhoneSystem(hello.system) || listsChange(hello.changes, CARD_FILE_KIND),
    // A view without the command's mark, the phone included, gets the line without it.
    through: viewHas(hello, "from-the-command"),
    // A view from before the voice's presses reads the mark as the command's alone.
    throughVoice: listsChange(hello.changes, CARD_VOICE_PRESSES),
    // An older desktop or phone reads answers strictly: a view gets the mark once its hello lists it.
    skipped: listsChange(hello.changes, CARD_ANSWER_SKIPPED),
    // A view that draws no place, the phone included, reads each such note as a line of words.
    places: listsChange(hello.changes, CARD_NOTE_PLACES),
    // An older desktop reads a card strictly; a phone ignores the lists until it answers them.
    liveReads: isPhoneSystem(hello.system) || listsChange(hello.changes, CARD_LIVE_READS),
    // An older view reads who answers as a closed set, or draws a plain field beside a masked one.
    answeredByCrewmate: listsChange(hello.changes, CARD_ANSWERED_BY_CREWMATE),
    // An older desktop reads a thread line strictly; a phone gets the pictures once it lists them.
    sent: listsChange(hello.changes, SENT_PICTURES),
    sentFiles: listsChange(hello.changes, SENT_FILES),
    // A view that words no thread line's fact, the phone included, reads it in this home's language.
    lineSaid: listsChange(hello.changes, THREAD_LINE_SAID),
    // An older desktop reads a change link strictly, so it reads its English label alone.
    revisionSaid: listsChange(hello.changes, REVISION_LINK_SAID),
    planSteps: listsChange(hello.changes, PLAN_STEPS_IN_BODY),
    fseventsd: listsChange(hello.changes, FSEVENTSD_RESOURCE_READING),
    fseventsdAutomatic: listsChange(hello.changes, FSEVENTSD_AUTO_RESTART),
    modelEffort: isPhoneSystem(hello.system) || listsChange(hello.changes, FIRSTMATE_CARD_EFFORT),
    askedReplied: isPhoneSystem(hello.system) || listsChange(hello.changes, CARD_ASKED_REPLIED),
    // An older desktop reads a card strictly; a phone without the change ignores the field.
    projects: isPhoneSystem(hello.system) || listsChange(hello.changes, CARD_PROJECTS),
    // An older desktop reads a card strictly; a phone without the change ignores the field.
    snooze: isPhoneSystem(hello.system) || listsChange(hello.changes, CARD_SNOOZE),
    // An older desktop reads a card strictly; a phone without the change ignores the field.
    screenStep: isPhoneSystem(hello.system) || listsChange(hello.changes, CARD_SCREEN_STEP),
    handle: isPhoneSystem(hello.system) || listsChange(hello.changes, JUST_HANDLE_IT),
    screenStepInput:
      isPhoneSystem(hello.system) || listsChange(hello.changes, CARD_SCREEN_STEP_INPUT),
    // An older view reads a required action's version by a pattern that refuses a build's time.
    buildNames: listsChange(hello.changes, REQUIRED_BUILD_NAMES),
    // An older desktop reads a card strictly; a phone ignores the mark.
    appNote: isPhoneSystem(hello.system) || listsChange(hello.changes, CARD_APP_NOTE),
    // An older desktop reads a card strictly; a phone ignores the field.
    hasThread: isPhoneSystem(hello.system) || listsChange(hello.changes, CARD_HAS_THREAD),
  };
}

/**
 * How a view is sent a push that stays outside the numbering: as a `live`
 * frame, under the newest number for a view from before its change, or not at
 * all, as a phone, which never reads it.
 */
export type Unnumbered = "live" | "numbered" | "none";

export function unnumberedFor(hello: ViewHello, name: FoldedInto16): Unnumbered {
  if (isPhoneSystem(hello.system)) return "none";
  return viewHas(hello, name) ? "live" : "numbered";
}

/** The look's later choices and panel reads a view does not have, which it cannot read (`lookFor`). */
export function unreadLook(hello: ViewHello): string[] {
  return [
    ...(listsChange(hello.changes, FORGE_COMMIT_IDENTITY) ? [] : ["commitIdentity"]),
    ...(listsChange(hello.changes, FORGE_ACCOUNTS) ? [] : [FORGE_ACCOUNTS_UNREAD]),
    ...(listsChange(hello.changes, FORGE_ACCOUNT_ADDRESS) ? [] : ["accountAddress"]),
    ...(viewHas(hello, "language-choice") ? [] : ["language"]),
    ...(viewHas(hello, "font-choice") ? [] : ["fonts"]),
    ...(listsChange(hello.changes, AMBIENT_MUSIC) ? [] : ["ambientMusic", "ambientVolume"]),
    ...(listsChange(hello.changes, AMBIENT_PAUSE) ? [] : ["ambientPaused"]),
    ...(listsChange(hello.changes, AMBIENT_STYLE) ? [] : ["ambientStyle"]),
    ...(listsChange(hello.changes, AMBIENT_AWAY) ? [] : ["ambientPlaysWhenAway"]),
    ...(listsChange(hello.changes, CREW_GROUPING) ? [] : ["crewGrouping"]),
    ...(listsChange(hello.changes, CREW_GROUPING_NONE) ? [] : [CREW_GROUPING_NONE_UNREAD]),
    ...(listsChange(hello.changes, CREW_LABELS) ? [] : ["crewLabels"]),
    ...(listsChange(hello.changes, CARD_VIEW) ? [] : ["cardView"]),
    ...(listsChange(hello.changes, SIDE_BY_SIDE_VIEWS) ? [] : ["sideBySideViews"]),
    ...(listsChange(hello.changes, CARDS_ROOM) ? [] : ["cardsRoom"]),
    ...(listsChange(hello.changes, CHAT_BESIDE) ? [] : ["chatBesideWideCards"]),
    ...(listsChange(hello.changes, NEW_OPENS_CARDS) ? [] : ["newOpensCards"]),
    ...(listsChange(hello.changes, CHOICE_LEAVES_AT_ONCE) ? [] : ["choiceLeavesAtOnce"]),
    ...(listsChange(hello.changes, CARD_BACK) ? [] : ["cardBack"]),
    ...(listsChange(hello.changes, CREW_FINISHES_DECLARED) ? [] : ["crewFinishesDeclared"]),
    ...(listsChange(hello.changes, CARD_SCREEN_STEP) ? [] : ["screenSteps"]),
    ...(listsChange(hello.changes, READ_CARDS_ALOUD) ? [] : ["readCardsAloud"]),
    ...(listsChange(hello.changes, BUILD_CONTENTS) ? [] : ["buildContents"]),
    ...(listsChange(hello.changes, SEND_OPENS_CONVERSATION) ? [] : ["sendOpensConversation"]),
    ...(listsChange(hello.changes, HATS_LINE_HEIGHT) ? [] : ["hatsLineHeight"]),
    ...(listsChange(hello.changes, CURSORLESS_CARD_CURSOR) ? [] : ["cursorlessCardCursor"]),
    ...(listsChange(hello.changes, FAST_PATH_PRESSES) ? [] : ["fastPathPresses"]),
    ...(listsChange(hello.changes, WINDOW_TITLE_NAMES_VIEW) ? [] : ["windowTitleNamesView"]),
    ...(listsChange(hello.changes, NEXT_TAB_FOLLOWS_VIEW) ? [] : ["nextTabFollowsView"]),
    ...(listsChange(hello.changes, COMPUTER_LINKS) ? [] : ["computerLinks"]),
    ...(listsChange(hello.changes, ZEN_MODE) ? [] : ["zenOffered", "zen"]),
    ...(listsChange(hello.changes, MAGAZINE_COLUMNS) ? [] : ["magazineColumns"]),
    ...(listsChange(hello.changes, CARD_MINI_MAP) ? [] : ["cardMiniMap"]),
    ...(listsChange(hello.changes, CARD_MINI_MAP_WIDENS) ? [] : ["cardMiniMapWidens"]),
    ...(listsChange(hello.changes, TASK_KEY_NAMES) ? [] : ["taskKeyNames"]),
    ...(listsChange(hello.changes, PRIVATE_DETAILS_SHOWN) ? [] : ["privateDetailsShown"]),
    ...(listsChange(hello.changes, TRADEOFF_CHART) ? [] : ["tradeoffChart"]),
    ...(listsChange(hello.changes, SMALLER_SIZES) ? [] : [SIZES_BELOW_100]),
    ...(listsChange(hello.changes, COLOR_THEME) ? [] : ["colorTheme"]),
    ...(listsChange(hello.changes, OWN_COLOR_THEMES) ? [] : ["ownColorThemes"]),
    ...(listsChange(hello.changes, THEME_LOOKS) ? [] : [THEME_LOOKS_UNREAD]),
    ...(listsChange(hello.changes, USAGE_WRAPPED_CHOICES) ? [] : ["usageWrapped"]),
    ...(listsChange(hello.changes, USAGE_WRAPPED_OPENED) ? [] : ["usageWrappedOpened"]),
    ...(listsChange(hello.changes, SETTINGS_CURRENT) ? [] : ["settings.current"]),
    ...(listsChange(hello.changes, AMBIENT_OWN_STYLES) &&
    listsChange(hello.changes, AMBIENT_OWN_STYLES_UNCAPPED)
      ? []
      : ["ambientOwnStyles"]),
    // Not the look, but read as strictly: where devices find a Windows home.
    ...(listsChange(hello.changes, DEVICE_ADDS_BY_ADDRESS) ? [] : ["addsByAddress"]),
    // The addresses a window gave a home, read as strictly.
    ...(listsChange(hello.changes, HOME_ADDED_ADDRESSES) ? [] : ["added"]),
    // What the browser door's port found, read as strictly.
    ...(listsChange(hello.changes, BROWSER_DOOR_FIREWALL) ? [] : ["browserFirewall"]),
    // A computer's work saved before its update, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, WORK_UPDATE_SAVING) ? [] : ["updateWork"]),
    // A computer's update its save's limit let go, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, UPDATE_LET_GO_CHANGE) ? [] : ["updateLetGo"]),
    // A device's update, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, COMPUTER_UPDATING) ? [] : ["updating"]),
    // A device's restart, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, COMPUTER_RESTARTING) ? [] : ["restarting"]),
    // A computer's awake line, which an older view's strict device list and own names cannot read.
    ...(listsChange(hello.changes, COMPUTER_AWAKE) ? [] : ["awake"]),
    // A computer's scheduler switch, which an older view's strict device list and own names cannot read.
    ...(listsChange(hello.changes, LOAD_SCHEDULER) ? [] : ["scheduler"]),
    // A computer's work hours, which an older view's strict device list and own names cannot read.
    ...(listsChange(hello.changes, COMPUTER_WORK_HOURS) ? [] : ["workHours"]),
    // A work service that could not join its home, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, WORK_JOINS_HOME) ? [] : ["joinFailed"]),
    // A device's own name under the one the person chose, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, DEVICE_SAVED_NAMES) ? [] : ["ownName"]),
    ...(listsChange(hello.changes, COMPUTER_TAILNET) ? [] : ["tailscaleCaller"]),
    // The Tailscale device a browser is open from, which an older view's strict browsers list cannot read.
    ...(listsChange(hello.changes, BROWSER_DOOR_TAILNET) ? [] : [BROWSER_CALLER_UNREAD]),
    // The switch for any device and the address it opens, which an older view's strict browsers list cannot read.
    ...(listsChange(hello.changes, BROWSER_ANY_DEVICE) ? [] : [BROWSER_ANY_DEVICE_UNREAD]),
    // A phone's own Tailscale, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, PHONE_TAILSCALE) ? [] : ["phoneTailscale"]),
    ...(listsChange(hello.changes, PACKAGE_KEPT_COPY) ? [] : ["keepsOwnCopy"]),
    // A computer's switches, which an older view's strict device list cannot read; it reads the narrower kind instead.
    ...(listsChange(hello.changes, DEVICE_ABILITIES_CHANGE) ? [] : ["abilities"]),
    // A computer on its system package, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, SYSTEM_PACKAGE_HELLO) ? [] : ["systemPackage"]),
    // A computer's package install order, its line by hand and that line's Ubuntu guess, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, PACKAGE_INSTALL_ORDER) ? [] : PACKAGE_INSTALL_ORDER_FIELDS),
    ...(listsChange(hello.changes, MCP_COMMAND_EDIT) ? [] : ["runsRevision"]),
    // Where an MCP server's row runs, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, INTEGRATION_RUNS_AT) ? [] : ["runsAt"]),
    // A row's Use on and its other rows of one service, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, INTEGRATION_USE_ON) ? [] : INTEGRATION_USE_ON_FIELDS),
    // Further Google accounts, which an older view reads as one Google row.
    ...(listsChange(hello.changes, GOOGLE_ACCOUNTS) ? [] : [GOOGLE_ACCOUNTS_UNREAD]),
    // A browser sign-in's attempt, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, SIGN_IN_ATTEMPTS) ? [] : ["signInAttempt"]),
    // The connected services list, which an older view's strict integrations view cannot read.
    ...(readsConnector(hello.changes) ? [] : ["connectors"]),
    // A service's screens ability, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, SCREENS_CHANGE) ? [] : [SCREENS_ABILITY_UNREAD]),
    // A service's commands ability, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, COMMANDS_CHANGE) ? [] : [COMMANDS_ABILITY_UNREAD]),
    // A service's newer consents, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, EVERY_BUTTON_CHANGE) ? [] : [EVERY_BUTTON_UNREAD]),
    ...(listsChange(hello.changes, CONNECTOR_ADMIN_CHANGE) ? [] : [OWN_CHOICES_UNREAD]),
    // A service's project limit, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, CLIENT_PROJECT_CHANGE) ? [] : [CLIENT_PROJECT_UNREAD]),
    // A client's answer page, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, ANSWER_PAGE_CHANGE) ? [] : [ANSWER_PAGE_UNREAD]),
    // The host an own app's secret goes to, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, MCP_OWN_APP_TOKEN_HOST) ? [] : ["signInTokenHost"]),
    // X's credits line, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, X_INTEGRATION) ? [] : ["outOfCredits"]),
    // A service's switch for the press card, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, ASK_ON_REFUSAL_CHANGE) ? [] : [ASK_ON_REFUSAL_UNREAD]),
    // A service's Allow everything switch, which an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, ALLOW_EVERYTHING_CHANGE) ? [] : [ALLOW_EVERYTHING_UNREAD]),
    // Discord's rows and chip, a kind an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, DISCORD_INTEGRATION) ? [] : [DISCORD_UNREAD]),
    // The accounts at cloud sandbox providers, a kind an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, CLOUD_INTEGRATION) ? [] : [CLOUD_UNREAD]),
    // The rows of panels that offer actions, a kind an older view's strict integrations view cannot read.
    ...(listsChange(hello.changes, PANEL_OFFERS) ? [] : [PANEL_OFFERS_UNREAD]),
    // An Android phone's system word, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, ANDROID_SYSTEM) ? [] : ["androidSystem"]),
    // A switch's policy reason, which an older view's strict device list cannot read.
    ...(listsChange(hello.changes, REMOTE_ALLOW_LIST) ? [] : ["abilityFixedPolicy"]),
    // Hat stability, which an older view's strict hats row cannot read.
    ...(listsChange(hello.changes, HATS_STABILITY) ? [] : [HATS_STABILITY_UNREAD]),
    // The empty-box hats' switch and answers, which an older view's strict hats row cannot read.
    ...(listsChange(hello.changes, HATS_EMPTY_BOX_ANSWERS) ? [] : [HATS_EMPTY_BOX_UNREAD]),
  ];
}
