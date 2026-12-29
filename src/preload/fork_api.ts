import type { ForkWindowApi } from "@shared/fork_windowApi";
import type {
  InvokeChannel,
  InvokeRequest,
  InvokeResponse,
  PushChannel,
  PushPayload,
} from "@shared/ipc";
import type { BridgeElectron } from "./api";
import { readableRequest } from "./readableRequest";
import type { createTrail, PageTrail } from "./trail";

/** A window that keeps no trail, such as the web view's page: every press goes unwritten. */
const UNTRACED: PageTrail = {
  kept: false,
  begin: () => "",
  pressing: () => null,
  settle: () => {},
  frameStep: () => null,
  frameDone: () => {},
  error: () => {},
};

/** What the fork's members of the window's API are built from, lent by `createApi` (./api.ts). */
export type ForkApiDeps = {
  invoke: <C extends InvokeChannel>(
    channel: C,
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>>;
  subscribe: <C extends PushChannel>(
    channel: C,
    listener: (payload: PushPayload<C>) => void,
  ) => () => void;
  trail: ReturnType<typeof createTrail> | null;
  files: Pick<BridgeElectron, "pathForFile">;
};

/**
 * The fork's members of `window.infinitary`, in one place so an upstream merge
 * meets one spread per namespace in ./api.ts instead of each member.
 */
export function forkApi({ invoke, subscribe, trail, files }: ForkApiDeps): ForkWindowApi {
  return {
    trail: {
      ...(trail?.page ?? UNTRACED),
      export: () => invoke("inf:trail:export"),
    },
    webView: {
      state: () => invoke("inf:webview:state"),
      set: (on) => invoke("inf:webview:set", on),
      setKeyless: (on) => invoke("inf:webview:keyless:set", on),
      setReach: (reach) => invoke("inf:webview:reach", reach),
    },
    voiceService: {
      get: () => invoke("inf:voice-service:get"),
      set: (settings) => invoke("inf:voice-service:set", settings),
    },
    dailyLock: {
      get: () => invoke("inf:daily-lock:get"),
      confirm: () =>
        readableRequest("inf:daily-lock:confirm", () => invoke("inf:daily-lock:confirm")),
      set: (on) => readableRequest("inf:daily-lock:set", () => invoke("inf:daily-lock:set", on)),
      onChange: (listener) => subscribe("inf:daily-lock:changed", listener),
    },
    task: {
      fastPath: (taskId, on, from) =>
        from
          ? invoke("inf:task:fast-path", taskId, on, from)
          : invoke("inf:task:fast-path", taskId, on),
    },
    keyboard: {
      onRunAsked: (listener) => subscribe("inf:keyboard:run-asked", listener),
      answerRun: (id, answer) => invoke("inf:keyboard:run-answer", id, answer),
      reportTalonState: (state) => invoke("inf:keyboard:talon-state", state),
    },
    cards: {
      snooze: (cardId, request) => invoke("inf:cards:snooze", cardId, request),
      screenShown: (shown) => invoke("inf:screens:shown", shown),
      named: (ids) => invoke("inf:cards:named", [...ids]),
      onScreenShow: (listener) => subscribe("inf:screens:show", listener),
    },
    settings: {
      onHats: (listener) => subscribe("inf:settings:hats", listener),
      getHats: () =>
        readableRequest("inf:settings:hats:get", () => invoke("inf:settings:hats:get")),
      setHats: (setting) =>
        readableRequest("inf:settings:hats:set", () => invoke("inf:settings:hats:set", setting)),
      onLineEnders: (listener) => subscribe("inf:settings:line-enders", listener),
      getLineEnders: () =>
        readableRequest("inf:settings:line-enders:get", () =>
          invoke("inf:settings:line-enders:get"),
        ),
      setLineEnders: (setting) =>
        readableRequest("inf:settings:line-enders:set", () =>
          invoke("inf:settings:line-enders:set", setting),
        ),
      getTypeAtCursor: () => invoke("inf:settings:type-at-cursor:get"),
      setTypeAtCursor: (on) =>
        readableRequest("inf:settings:type-at-cursor:set", () =>
          invoke("inf:settings:type-at-cursor:set", on),
        ),
      onCursorlessCheatsheetPage: (listener) =>
        subscribe("inf:settings:cursorless-cheatsheet-page", listener),
      getCursorlessCheatsheetPage: () =>
        readableRequest("inf:settings:cursorless-cheatsheet-page:get", () =>
          invoke("inf:settings:cursorless-cheatsheet-page:get"),
        ),
      setCursorlessCheatsheetPage: (setting) =>
        readableRequest("inf:settings:cursorless-cheatsheet-page:set", () =>
          invoke("inf:settings:cursorless-cheatsheet-page:set", setting),
        ),
      onCursorlessEngine: (listener) => subscribe("inf:settings:cursorless-engine", listener),
      getCursorlessEngine: () =>
        readableRequest("inf:settings:cursorless-engine:get", () =>
          invoke("inf:settings:cursorless-engine:get"),
        ),
      setCursorlessEngine: (setting) =>
        readableRequest("inf:settings:cursorless-engine:set", () =>
          invoke("inf:settings:cursorless-engine:set", setting),
        ),
      onCardButtonWords: (listener) => subscribe("inf:settings:card-button-words", listener),
      getCardButtonWords: () =>
        readableRequest("inf:settings:card-button-words:get", () =>
          invoke("inf:settings:card-button-words:get"),
        ),
      setCardButtonWords: (setting) =>
        readableRequest("inf:settings:card-button-words:set", () =>
          invoke("inf:settings:card-button-words:set", setting),
        ),
      readRunbookFiles: (id) => invoke("inf:settings:runbooks:files", id),
      getClaudeTokens: () => invoke("inf:settings:claude-tokens:get"),
      changeClaudeTokens: (change) => invoke("inf:settings:claude-tokens:change", change),
      mintClaudeToken: (request) => invoke("inf:settings:claude-tokens:mint", request),
      getEarlyReset: () => invoke("inf:settings:early-reset:get"),
      setEarlyReset: (enabled) =>
        readableRequest("inf:settings:early-reset:set", () =>
          invoke("inf:settings:early-reset:set", enabled),
        ),
      getProjectMap: () => invoke("inf:settings:project-map:get").then((read) => read.on),
      setProjectMap: (on) => invoke("inf:settings:project-map:set", { on }).then((read) => read.on),
      getRetiredDirectionWakes: () => invoke("inf:settings:retired-direction-wakes:get"),
      setRetiredDirectionWakes: (enabled) =>
        readableRequest("inf:settings:retired-direction-wakes:set", () =>
          invoke("inf:settings:retired-direction-wakes:set", enabled),
        ),
      getSavedTokenFirst: () => invoke("inf:settings:saved-token-first:get"),
      setSavedTokenFirst: (enabled) =>
        readableRequest("inf:settings:saved-token-first:set", () =>
          invoke("inf:settings:saved-token-first:set", enabled),
        ),
      getUpdateKeepsCrew: () => invoke("inf:settings:update-keeps-crew:get"),
      setUpdateKeepsCrew: (enabled) =>
        readableRequest("inf:settings:update-keeps-crew:set", () =>
          invoke("inf:settings:update-keeps-crew:set", enabled),
        ),
      getWordsAct: () => invoke("inf:settings:words-act:get"),
      setWordsAct: (enabled) =>
        readableRequest("inf:settings:words-act:set", () =>
          invoke("inf:settings:words-act:set", enabled),
        ),
      getToolActivity: () => invoke("inf:settings:tool-activity:get"),
      setToolActivity: (enabled) =>
        readableRequest("inf:settings:tool-activity:set", () =>
          invoke("inf:settings:tool-activity:set", enabled),
        ),
      getHoldDuringCondense: () => invoke("inf:settings:hold-during-condense:get"),
      setHoldDuringCondense: (enabled) =>
        readableRequest("inf:settings:hold-during-condense:set", () =>
          invoke("inf:settings:hold-during-condense:set", enabled),
        ),
    },
    models: {
      setSimpleOnly: (key, on) =>
        readableRequest("inf:models:simple-only:set", () =>
          invoke("inf:models:simple-only:set", key, on),
        ),
      setUseWhen: (key, rule) =>
        readableRequest("inf:models:use-when", () => invoke("inf:models:use-when", key, rule)),
    },
    releaseNotes: {
      buildContents: () => invoke("inf:app:build-contents"),
    },
    accounts: {
      setUseWhen: (accountId, rule, deviceId) =>
        readableRequest("inf:accounts:use-when", () =>
          deviceId
            ? invoke("inf:accounts:use-when", accountId, rule, deviceId)
            : invoke("inf:accounts:use-when", accountId, rule),
        ),
      useWhen: () => invoke("inf:accounts:use-when:read"),
      setRecommendationTool: (setting) =>
        readableRequest("inf:accounts:recommendation-tool", () =>
          invoke("inf:accounts:recommendation-tool", setting),
        ),
      passAnyway: (accountKey, taskId) =>
        readableRequest("inf:accounts:use-anyway", () =>
          invoke("inf:accounts:use-anyway", accountKey, taskId ?? null),
        ),
      anywayOffer: () => invoke("inf:accounts:use-anyway-offer:get"),
      setAnywayOffer: (on) =>
        readableRequest("inf:accounts:use-anyway-offer:set", () =>
          invoke("inf:accounts:use-anyway-offer:set", on),
        ),
      modelRules: () => invoke("inf:accounts:model-rules:read"),
      setAccountModels: (request) => invoke("inf:accounts:model-rules:account", request),
      setModelOnlyOn: (request) => invoke("inf:accounts:model-rules:only", request),
      setModelRulesOn: (on) => invoke("inf:accounts:model-rules:on", on),
    },
    secrets: {
      keepFile: (input) => invoke("inf:secrets:keep-file", input),
      openDrop: (pass) =>
        readableRequest("inf:app:open-secret-drop", () => invoke("inf:app:open-secret-drop", pass)),
      saveTemplate: (pass) =>
        readableRequest("inf:app:save-secret-template", () =>
          invoke("inf:app:save-secret-template", pass),
        ),
      removeCopy: (file) =>
        readableRequest("inf:app:remove-dropped-file", () => {
          // Only a file the person handed to this window has a path to remove.
          const path = files.pathForFile(file);
          if (!path) throw new Error("This file could not be removed. Delete it yourself.");
          return invoke("inf:app:remove-dropped-file", path);
        }),
      pathOf: (file) => {
        try {
          return files.pathForFile(file);
        } catch {
          return "";
        }
      },
    },
    integrations: {
      commandCrew: () => invoke("inf:integrations:command-crew:get"),
      setCommandCrew: (on) => invoke("inf:integrations:command-crew:set", on),
      pauseConnector: (name, paused) => invoke("inf:connector:pause", name, paused),
      setConnectorAllowed: (name, tick) => invoke("inf:connector:allowed", name, tick),
      removeConnector: (name) => invoke("inf:connector:remove", name),
      connectorMoves: () => invoke("inf:connector:moves:get"),
      setConnectorMoves: (on) => invoke("inf:connector:moves:set", on),
      connectorZoom: () => invoke("inf:connector:zoom:get"),
      setConnectorZoom: (on) => invoke("inf:connector:zoom:set", on),
      connectorUsage: () => invoke("inf:connector:usage:get"),
      setConnectorUsage: (on) => invoke("inf:connector:usage:set", on),
      connectorAccounts: () => invoke("inf:connector:account-setup:get"),
      setConnectorAccounts: (on) => invoke("inf:connector:account-setup:set", on),
      connectorBatch: () => invoke("inf:connector:batch:get"),
      setConnectorBatch: (on) => invoke("inf:connector:batch:set", on),
      connectorAnswerLink: (name, how, base) =>
        base === undefined
          ? invoke("inf:connector:answer-link", name, how)
          : invoke("inf:connector:answer-link", name, how, base),
      logLinks: () => invoke("inf:log-links:list"),
      changeLogLinks: (change) => invoke("inf:log-links:change", change),
    },
  };
}
