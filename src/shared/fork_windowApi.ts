import type {
  AccountUseWhen,
  AccountUseWhenMap,
  PreferEnds,
  UseWhenStates,
} from "./accountUseWhen";
import type { BuildContents } from "./buildContents";
import type { CardButtonWordsSettings, TalonState } from "./cardButtonWords";
import type { NamedCard } from "./cardRefs";
import type { TaskMoveFrom } from "./cards";
import type {
  ClaudeTokenChange,
  ClaudeTokenChanged,
  ClaudeTokenFolderView,
  ClaudeTokenMintAnswer,
  ClaudeTokenMintRequest,
} from "./claudeTokenFolder";
import type { ConnectorTick } from "./connector";
import type { ConnectorBatch } from "./connectorBatch";
import type { ConnectorZoom } from "./connectorZoom";
import type { CheatsheetPage } from "./cursorlessCheatsheet";
import type { CursorlessEngineSettings } from "./cursorlessEngine";
import type { DailyLockState } from "./dailyLock";
import type {
  AccountModelRulesSaved,
  AccountModelRulesView,
  AccountModelsRequest,
  ModelOnlyOnRequest,
} from "./fork_accountModels";
import type { ConnectorMoves } from "./fork_screenMoves";
import type { SlowCallReport } from "./fork_slowCallReports";
import type { SlowCallLimit } from "./fork_slowCalls";
import type { HatsSettings } from "./hats";
import type { CommandCrew, IntegrationsView } from "./integrations";
import type { WindowTrail } from "./interactionTrail";
import type { LineEnderSettings } from "./lineEnders";
import type { LogLinkChange, LogLinkChangeResult, LogLinksView } from "./logLinks";
import type { ModelSlotsView } from "./modelSlots";
import type { ModelUseWhen } from "./modelUseWhen";
import type { RecommendationOutcomes, RecommendationToolSetting } from "./recommendationTool";
import type { RunbookFiles } from "./runbooks";
import type { ScreenShow, ScreenShown } from "./screens";
import type { SecretKeepFile, SecretKeepFileInput } from "./secrets";
import type { ConnectorUsage } from "./usageNow";
import type { WindowRunAnswer, WindowRunAsked } from "./windowRun";

/**
 * The fork's members of the window's API, one place for upstream merges to leave alone
 * (`FirstmateApi` in ./windowApi intersects each namespace with its part here).
 */
export type ForkWindowApi = {
  trail: WindowTrail;
  /**
   * The card overlay (docs/card-overlay.md): its switch and key, this
   * computer's own, and the calls only the overlay's own page makes.
   */
  /** This computer's web view switch and the links it hands out (docs/web-view.md, "The setting"). */
  webView: {
    state: () => Promise<import("./webViewSetting").WebViewState>;
    set: (on: boolean) => Promise<import("./webViewSetting").WebViewState>;
    setKeyless: (on: boolean) => Promise<import("./webViewSetting").WebViewState>;
    setReach: (
      reach: import("./webViewSetting").WebViewReachChoice,
    ) => Promise<import("./webViewSetting").WebViewState>;
  };
  /** Calls through the person's own voice service (docs/fork_voice-service.md). */
  voiceService: {
    get: () => Promise<import("./fork_voiceService").VoiceServiceView>;
    set: (
      settings: import("./fork_voiceService").VoiceServiceSettings,
    ) => Promise<import("./fork_voiceService").VoiceServiceView>;
  };
  /** The daily lock (docs/daily-lock.md): the first mate's computer's, on every screen. */
  dailyLock: {
    get: () => Promise<DailyLockState>;
    confirm: () => Promise<DailyLockState>;
    set: (on: boolean) => Promise<DailyLockState>;
    onChange: (listener: (state: DailyLockState) => void) => () => void;
  };
  secrets: {
    /** A file for an ask card: its pass and a path or bytes (`secrets-ask-file`). */
    keepFile: (input: SecretKeepFileInput) => Promise<SecretKeepFile>;
    /** Shows an ask's drop folder; only a window on the first mate's computer can. */
    openDrop: (pass: string) => Promise<{ ok: true }>;
    /** Saves an ask's template into this computer's Downloads. */
    saveTemplate: (pass: string) => Promise<{ savedAs: string }>;
    /** Removes this computer's copy of a file whose bytes the first mate's computer took. */
    removeCopy: (file: File) => Promise<{ ok: true }>;
    /** The path of a dropped or chosen file on this computer, or "" when it has none. */
    pathOf: (file: File) => string;
  };
  task: {
    /**
     * The captain's fast path: priority 0 with `on`, the priority it had
     * before (normal when none) with `on` false; the record's head, the
     * Tasks rows and the board tiles.
     */
    fastPath: (
      taskId: string,
      on: boolean,
      /** The panel whose page the captain pressed it in, by its title. */
      from?: TaskMoveFrom,
    ) => Promise<{ ok: true } | { ok: false; text: string }>;
  };
  keyboard: {
    /** A window command asked from outside the window (`infinitary-axi window`), which the page answers by its id. */
    onRunAsked: (listener: (asked: WindowRunAsked) => void) => () => void;
    answerRun: (id: string, answer: WindowRunAnswer) => Promise<{ ok: true }>;
    /** What Talon may say of the shown card, told whenever it changes (docs/talon-door.md). */
    reportTalonState: (state: TalonState) => Promise<unknown>;
  };
  cards: {
    /** Snooze: put the card aside until a time (docs/card-threads.md, "Snooze"). */
    snooze: (
      cardId: string,
      request: { choice: "hour" | "tonight" | "tomorrow"; zone: string } | { at: number },
    ) => Promise<{ until?: number; refusal?: string }>;
    /**
     * Which open card this window shows in front, and whether it is on view
     * (`inf:screens:shown`, docs/screens.md); absent on an older preload.
     */
    screenShown?: (shown: ScreenShown) => Promise<{ ok: true }>;
    /** Which of these card ids (at most `CARD_IDS_PER_READ`) this computer keeps a card for, and where; an id with no card is left out. */
    named: (ids: readonly string[]) => Promise<NamedCard[]>;
    /** What a program asked of the screens that show the cards (`inf:screens:show`). */
    onScreenShow?: (listener: (show: ScreenShow) => void) => () => void;
  };
  settings: {
    /** Settings → Keyboard's Cursorless group, pushed whole after every write (docs/hats.md). */
    onHats: (listener: (setting: HatsSettings) => void) => () => void;
    getHats: () => Promise<HatsSettings>;
    setHats: (setting: HatsSettings) => Promise<HatsSettings>;
    /** Settings → Keyboard → Line enders, pushed whole after every write (docs/composer.md, "Line enders"). */
    onLineEnders: (listener: (setting: LineEnderSettings) => void) => () => void;
    getLineEnders: () => Promise<LineEnderSettings>;
    setLineEnders: (setting: LineEnderSettings) => Promise<LineEnderSettings>;
    /** Whether Cursorless commands type at the cursor in an input box; a row of its own (docs/talon-door.md). */
    getTypeAtCursor: () => Promise<boolean>;
    setTypeAtCursor: (on: boolean) => Promise<boolean>;
    /** The Cheatsheet page address of the same group, pushed whole after every write (docs/hats.md, "The cheatsheet"). */
    onCursorlessCheatsheetPage: (listener: (setting: CheatsheetPage) => void) => () => void;
    getCursorlessCheatsheetPage: () => Promise<CheatsheetPage>;
    setCursorlessCheatsheetPage: (setting: CheatsheetPage) => Promise<CheatsheetPage>;
    /** Word separators of the same group, pushed whole after every write (docs/hats.md, "The setting"). */
    onCursorlessEngine: (listener: (setting: CursorlessEngineSettings) => void) => () => void;
    getCursorlessEngine: () => Promise<CursorlessEngineSettings>;
    setCursorlessEngine: (setting: CursorlessEngineSettings) => Promise<CursorlessEngineSettings>;
    /** The switch for saying a card's button, pushed whole after every write (docs/talon-door.md). */
    onCardButtonWords: (listener: (setting: CardButtonWordsSettings) => void) => () => void;
    getCardButtonWords: () => Promise<CardButtonWordsSettings>;
    setCardButtonWords: (setting: CardButtonWordsSettings) => Promise<CardButtonWordsSettings>;
    /** A runbook's files for the viewer, read-only (docs/runbooks.md, "Viewing a runbook"). */
    readRunbookFiles: (id: string) => Promise<RunbookFiles>;
    /** The reporting connection the person adds (docs/usage-report.md). */
    getClaudeTokens: () => Promise<ClaudeTokenFolderView>;
    changeClaudeTokens: (change: ClaudeTokenChange) => Promise<ClaudeTokenChanged>;
    mintClaudeToken: (request: ClaudeTokenMintRequest) => Promise<ClaudeTokenMintAnswer>;
    getEarlyReset: () => Promise<boolean>;
    setEarlyReset: (enabled: boolean) => Promise<boolean>;
    getProjectMap: () => Promise<boolean>;
    setProjectMap: (on: boolean) => Promise<boolean>;
    getRetiredDirectionWakes: () => Promise<boolean>;
    setRetiredDirectionWakes: (enabled: boolean) => Promise<boolean>;
    getSavedTokenFirst: () => Promise<boolean>;
    setSavedTokenFirst: (enabled: boolean) => Promise<boolean>;
    /** Whether a Claude crewmate's conversation is kept across an update; a row of its own in General. */
    getUpdateKeepsCrew: () => Promise<boolean>;
    setUpdateKeepsCrew: (enabled: boolean) => Promise<boolean>;
    /** From how many milliseconds a function's call is logged, 0 for none (docs/fork_slow-calls.md); a row of its own in General. */
    getSlowCallLimit: () => Promise<SlowCallLimit>;
    setSlowCallLimit: (limit: SlowCallLimit) => Promise<SlowCallLimit>;
    /** What this window's page timed, for its own app's log. */
    reportSlowCalls: (report: SlowCallReport) => Promise<{ ok: true }>;
    getWordsAct: () => Promise<boolean>;
    setWordsAct: (enabled: boolean) => Promise<boolean>;
    getToolActivity: () => Promise<boolean>;
    setToolActivity: (enabled: boolean) => Promise<boolean>;
    getHoldDuringCondense: () => Promise<boolean>;
    setHoldDuringCondense: (enabled: boolean) => Promise<boolean>;
  };
  models: {
    /** Keeps one offering to simple work (docs/routing.md, "Simple work only"), or lets it go. */
    setSimpleOnly: (key: string, on: boolean) => Promise<ModelSlotsView>;
    /** Saves one model's Use when rule (null for always); returns the refreshed view. */
    setUseWhen: (key: string, rule: ModelUseWhen | null) => Promise<ModelSlotsView>;
  };
  releaseNotes: {
    /** What this computer's build adds to its upstream version, newest first; null where it says nothing (docs/alpha.md, "Fork versions"). */
    buildContents: () => Promise<BuildContents | null>;
  };
  accounts: {
    /** Saves an account's Use when rule, null for By the rules with no condition (docs/use-when.md). */
    setUseWhen: (
      accountId: string,
      rule: AccountUseWhen | null,
      deviceId?: string,
    ) => Promise<{ ok: true; label?: string; where?: string }>;
    /** Every account's Use when rule by account key, and when each preference ends. */
    useWhen: () => Promise<{
      rules: AccountUseWhenMap;
      preferEnds: PreferEnds;
      state?: UseWhenStates;
      recommendationTool?: RecommendationToolSetting;
      toolOutcomes?: RecommendationOutcomes;
    }>;
    /** Saves the Recommendation tool: none, an address or a command (docs/use-when.md, "Asking my tool"). */
    setRecommendationTool: (setting: RecommendationToolSetting) => Promise<{ ok: true }>;
    /** The account model rules, each Claude account's and the feature's switch (docs/fork_account-models.md). */
    modelRules: () => Promise<AccountModelRulesView>;
    /** Sets the models one account may run; null models is every model it serves. */
    setAccountModels: (request: AccountModelsRequest) => Promise<AccountModelRulesSaved>;
    /** Keeps one model to the accounts named; null accounts is any account. */
    setModelOnlyOn: (request: ModelOnlyOnRequest) => Promise<AccountModelRulesSaved>;
    /** Turns the account model rules on or off. */
    setModelRulesOn: (on: boolean) => Promise<AccountModelRulesView>;
  };
  integrations: {
    /** Whether the crew's programs may run the Infinitary command (Let the crew run it). */
    commandCrew: () => Promise<CommandCrew>;
    /** Turn Let the crew run it on or off: the captain's own click in Settings. */
    setCommandCrew: (on: boolean) => Promise<CommandCrew>;
    pauseConnector: (name: string, paused: boolean) => Promise<IntegrationsView>;
    setConnectorAllowed: (name: string, tick: ConnectorTick) => Promise<IntegrationsView>;
    removeConnector: (name: string) => Promise<IntegrationsView>;
    /** Whether connected programs may move what Infinitary's screens show (Let programs move what your screens show). */
    connectorMoves: () => Promise<ConnectorMoves>;
    setConnectorMoves: (on: boolean) => Promise<ConnectorMoves>;
    /** Whether connected programs may zoom Infinitary's windows (Let programs zoom your windows). */
    connectorZoom: () => Promise<ConnectorZoom>;
    setConnectorZoom: (on: boolean) => Promise<ConnectorZoom>;
    connectorUsage: () => Promise<ConnectorUsage>;
    setConnectorUsage: (on: boolean) => Promise<ConnectorUsage>;
    /** Whether the command and connected programs may set up accounts (docs/helper/fork_account-commands.md). */
    connectorAccounts: () => Promise<ConnectorUsage>;
    setConnectorAccounts: (on: boolean) => Promise<ConnectorUsage>;
    connectorBatch: () => Promise<ConnectorBatch>;
    setConnectorBatch: (on: boolean) => Promise<ConnectorBatch>;
    /** Makes (or replaces), reads or ends a client's answer page address; null when it has none. */
    connectorAnswerLink: (
      name: string,
      how: "make" | "copy" | "remove",
      base?: string,
    ) => Promise<{ address: string | null }>;
    /** The devices that hold a log link: names and times, never a key. */
    logLinks: () => Promise<LogLinksView>;
    /** Makes a device's log link (answering its path with the key, once) or ends one. */
    changeLogLinks: (change: LogLinkChange) => Promise<LogLinkChangeResult>;
  };
};
