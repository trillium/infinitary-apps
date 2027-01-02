import type { WholeSection } from "./fork_wholeSettings";

/**
 * Fork: where each setting stands on the phone's All settings page
 * (docs/helper/fork_whole-settings.md). Every line of the action catalog
 * (`ACTIONS`) and every act outside it (`ADMIN_ACTS`) is named here once:
 * offered, with what its value's fields are called and where their choices
 * come from, or left out with its ground; a setting of the computer's
 * Settings that neither list holds is left out in `WHOLE_SETTINGS_BESIDE`.
 * The core's `fork_wholeSettingsTable.test.ts` fails when a new setting, or
 * a new row of the computer's Settings, is named nowhere here.
 */

/**
 * Why the page leaves a setting out. Each ground is one sentence the phone
 * shows (`forkWholeWhy…`): a card's own button, a task's own act, a page it
 * only opens in the computer's window, a sign-in, key or joining link, one
 * step of a flow that starts in the computer's Settings, something the
 * computer itself must give (a folder, a program it runs, the person at it),
 * Secrets, a window's own program, a question the computer asks first, the
 * first mate's own step, a value that takes an editor of its own, a page
 * this phone already has, or a row only the computer's own Settings changes.
 */
export const WHOLE_GROUNDS = [
  "card",
  "task",
  "opens",
  "credential",
  "flow",
  "at-computer",
  "secrets",
  "window",
  "asks-first",
  "first-mate",
  "editor",
  "here",
  "there",
] as const;
export type WholeGround = (typeof WHOLE_GROUNDS)[number];

/**
 * What a field's choices are read from: the computer's own list of each.
 * `placement` is where a project's tasks may run: a computer, wherever the
 * app places them, or a cloud sandbox where the computer's Settings offers one. `account` lists every computer's accounts and
 * `own-account` only the first mate's own, which alone can run it.
 */
export const WHOLE_TARGETS = [
  "account",
  "own-account",
  "device",
  "placement",
  "repo",
  "project",
  "model",
  "provider",
  "integration",
  "automation",
  "kept-job",
  "private-site",
  "connector",
  "decision-use",
  "decision-provider",
  "website-sign-in",
  "ambient-style",
  "live-voice-speaker",
  "language",
  "theme",
] as const;
export type WholeTarget = (typeof WHOLE_TARGETS)[number];

/** A field's name on the page, each a catalog message (`forkWholeL…`). */
export const WHOLE_LABELS = [
  "on",
  "paused",
  "allowed",
  "account",
  "computer",
  "to-computer",
  "project",
  "name",
  "model",
  "level",
  "speed",
  "reasoning",
  "provider",
  "integration",
  "effect",
  "automation",
  "notes",
  "job",
  "site",
  "program",
  "service",
  "plan",
  "address",
  "size",
  "keep-maximized",
  "volume",
  "style",
  "pace",
  "wait",
  "voice",
  "words",
  "separators",
  "strength",
  "place",
  "font",
  "language",
  "theme",
  "unit",
  "view",
  "grouping",
  "chart",
  "shows",
  "channel",
  "length",
  "choice",
  "point",
  "until",
  "what",
  "filter",
  "tool",
  "use",
  "grok",
  "no-hint-box",
  "hat-writes",
] as const;
export type WholeLabel = (typeof WHOLE_LABELS)[number];

/** The label a field takes from its own name where its entry names none. */
export const WHOLE_DEFAULT_LABELS: Readonly<Record<string, WholeLabel>> = {
  enabled: "on",
  on: "on",
  visible: "on",
  pause: "on",
  paused: "paused",
  allowed: "allowed",
  accountId: "account",
  deviceId: "computer",
  repoId: "project",
  projectId: "project",
  name: "name",
  label: "name",
  key: "model",
  slot: "level",
  speed: "speed",
  level: "reasoning",
  provider: "provider",
  site: "site",
  address: "address",
  size: "size",
  keepMaximized: "keep-maximized",
  volume: "volume",
  style: "style",
  pace: "pace",
  wait: "wait",
  words: "words",
  wordSeparators: "separators",
  strength: "strength",
  font: "font",
  language: "language",
  theme: "theme",
  unit: "unit",
  view: "view",
  grouping: "grouping",
  chart: "chart",
  length: "length",
  pick: "choice",
  point: "point",
  end: "until",
  kind: "what",
  filter: "filter",
  client: "tool",
  use: "use",
  effect: "effect",
  text: "notes",
};

export type WholeOffer = {
  how: "offer";
  section: WholeSection;
  /** The row of the computer's Settings whose title this takes (`SETTINGS_PLACES`); absent, its own message. */
  place?: string;
  /** Other rows of the computer's Settings this one stands for, such as a field of its value drawn as a row there. */
  also?: readonly string[];
  /** A field's label, where its own name gives none. */
  labels?: Readonly<Record<string, WholeLabel>>;
  /** A field's choices, read from the computer's list of each. */
  targets?: Readonly<Record<string, WholeTarget>>;
  /** Fields the row sends as they stand here and never draws. */
  fixed?: Readonly<Record<string, string | boolean>>;
  /** A field's current value, where the line reads it under another name. */
  from?: Readonly<Record<string, string>>;
  /**
   * Fields the row never draws, each with the drawn field it goes with: sent as the computer holds them now, read
   * at their `from`, whenever that field is sent, as the model a voice belongs to. While the computer holds none,
   * the field they go with is not drawn either.
   */
  carried?: Readonly<Record<string, string>>;
  /** A change that ends something or cannot be undone: the computer asks once before it runs it. */
  danger?: true;
  /**
   * Switches whose turning on is an agreement the computer shows beside them:
   * what is shared, a model's disclosure. A phone turns them off only.
   */
  agrees?: readonly string[];
};
export type WholeLeft = {
  how: "left";
  section: WholeSection;
  place?: string;
  also?: readonly string[];
  ground: WholeGround;
};
export type WholeEntry = WholeOffer | WholeLeft;

type Extras = Omit<WholeOffer, "how" | "section">;
const offer = (section: WholeSection, extras: Extras = {}): WholeOffer => ({
  how: "offer",
  section,
  ...extras,
});
const left = (
  section: WholeSection,
  ground: WholeGround,
  place?: string,
  also?: readonly string[],
): WholeLeft => ({
  how: "left",
  section,
  ground,
  ...(place ? { place } : {}),
  ...(also ? { also } : {}),
});
const sure = { danger: true } as const;
const account = { targets: { accountId: "account", deviceId: "device" } } as const;
const device = { targets: { deviceId: "device" } } as const;
const automation = { targets: { id: "automation" }, labels: { id: "automation" } } as const;
const keptJob = { targets: { id: "kept-job" }, labels: { id: "job" } } as const;
const integration = { targets: { id: "integration" }, labels: { id: "integration" } } as const;
/** A switch whose line takes the channel's own arguments and reads it back as `on`. */
const argSwitch = { labels: { "args.0": "on" }, from: { "args.0": "on" } } as const;

/**
 * Every setting by its catalog name or its act's name. A line whose value
 * names a program the computer runs or a file it reads is left to the
 * computer: a phone sends no command for a computer to run.
 */
export const WHOLE_SETTINGS_TABLE: Readonly<Record<string, WholeEntry>> = {
  // General
  "words-act-like-clicks": offer("general", { place: "words-act-like-clicks" }),
  "daily-lock": offer("general", { place: "daily-lock" }),
  "daily-lock-confirm": left("general", "here"),
  "start-at-login": offer("general", { place: "start-at-login" }),
  "show-in-dock": offer("general", { place: "show-in-dock" }),
  notifications: offer("general", { place: "notifications" }),
  "crew-actions": offer("general", { place: "crew-actions" }),
  "project-map": offer("general", { place: "project-map" }),
  hooks: left("general", "at-computer", "hooks"),
  "hooks-change": left("general", "at-computer"),
  dictation: left("general", "window", "dictation"),
  "voice-model": left("general", "window"),
  "panels-switch": offer("general", {
    place: "your-panels",
    labels: { "args.0": "on" },
    from: { "args.0": "enabled" },
  }),
  "kept-files": offer("general", { place: "kept-working-files" }),
  "kept-files-remove": offer("general", sure),
  "set-aside-remove": left("general", "editor", "set-aside"),
  purge: offer("general", { place: "purge-task-data", ...sure }),
  "delete-outside": offer("general", sure),
  diagnostics: offer("general", {
    place: "diagnostics",
    fixed: { "args.0": "diagnostics" },
    labels: { "args.1": "on" },
    from: { "args.1": "enabled" },
    agrees: ["args.1"],
  }),
  contribution: offer("general", {
    place: "contribution",
    fixed: { "args.0": "contribution" },
    labels: { "args.1": "on" },
    from: { "args.1": "enabled" },
    agrees: ["args.1"],
  }),
  "sharing-ask": left("general", "card"),
  "crew-finishes-declared": offer("general", { place: "crew-finishes-declared" }),
  "retired-direction-wakes": offer("general", { place: "retired-direction-wakes" }),
  "screen-steps": offer("general", { place: "screen-steps" }),
  "update-keeps-crew": offer("general", { place: "update-keeps-crew" }),
  "hold-during-condense": offer("general", { place: "hold-during-condense" }),
  "build-contents": offer("general", { place: "build-contents" }),
  "web-view": left("general", "at-computer", "web-view", ["web-view-reach", "web-view-keyless"]),
  "private-details": left("general", "window", "private-details"),
  "update-channel": left("general", "window"),
  "update-check": left("general", "window"),
  "update-install": left("general", "window"),
  "update-later": left("general", "window"),
  "update-password-free-off": left("general", "at-computer"),
  "home-update-channel": offer("general", {
    place: "update-channel",
    labels: { "args.0": "channel" },
    from: { "args.0": "channel" },
  }),
  "home-update-install": left("general", "here"),
  "home-update-later": left("general", "here"),
  "home-update-check": left("general", "here"),
  "release-page": left("general", "opens"),
  "show-whats-new": left("general", "opens"),
  "show-settings": left("general", "opens"),
  "show-task": left("general", "opens"),
  "show-card": left("general", "opens"),
  "card-aside": left("general", "card"),
  "card-press": left("general", "card"),
  "card-close": left("general", "card"),
  recovery: left("general", "card"),
  "task-actions": left("general", "task"),
  settle: left("general", "task"),
  direction: left("general", "editor"),
  "app-quit": left("general", "window"),
  "command-stop": left("general", "window", "stop-command"),
  "command-restart": left("general", "window"),
  "first-mate-leave": left("general", "window"),
  "first-mate-show": left("general", "window"),

  // Appearance: the look of Infinitary's window on the computer itself.
  language: offer("appearance", { place: "language", targets: { language: "language" } }),
  "window-size": offer("appearance", { place: "size" }),
  "card-size": offer("appearance", { place: "default-card-size", also: ["keep-cards-maximized"] }),
  "card-view": offer("appearance"),
  "side-by-side-views": offer("appearance", { place: "side-by-side-views" }),
  "zen-mode-offered": offer("appearance", { place: "zen-mode-offered" }),
  "zen-mode": offer("appearance"),
  "magazine-columns": offer("appearance", { place: "magazine-columns" }),
  "card-mini-map": offer("appearance", { place: "card-mini-map" }),
  "card-mini-map-widens": offer("appearance", { place: "card-mini-map-widens" }),
  "cards-room": offer("appearance", { place: "cards-room" }),
  "crew-labels": offer("appearance", { place: "crew-labels", labels: { label: "shows" } }),
  "crew-model-names": offer("appearance"),
  "crew-grouping": offer("appearance", { place: "crew-grouping" }),
  "window-wash": offer("appearance", { place: "window-wash" }),
  theme: offer("appearance", { place: "theme", targets: { theme: "theme" } }),
  "own-theme": left("appearance", "editor"),
  font: offer("appearance", {
    labels: { slot: "place" },
    also: ["font-app", "font-reading", "font-code"],
  }),
  "ambient-music": offer("appearance", {
    place: "ambient-music",
    also: ["ambient-style", "ambient-volume"],
    targets: { style: "ambient-style" },
  }),
  "ambient-own-style": left("appearance", "editor", "ambient-own"),
  "ambient-away": offer("appearance", { place: "ambient-away" }),
  "task-key-names": offer("appearance", { place: "task-key-names" }),
  "tradeoff-chart": offer("appearance", { place: "tradeoff-chart" }),
  "new-opens-cards": offer("appearance", { place: "new-opens-cards" }),
  "chat-beside": offer("appearance", { place: "chat-beside" }),
  "choice-leaves-at-once": offer("appearance", { place: "choice-leaves-at-once" }),
  "card-back": offer("appearance", { place: "card-back" }),
  "read-cards-aloud": offer("appearance", { place: "read-cards-aloud" }),
  "send-opens-conversation": offer("appearance", { place: "send-opens-conversation" }),
  "fast-path-presses": offer("appearance", { place: "fast-path-presses" }),
  "computer-links": offer("appearance", { place: "computer-links" }),

  // Panels
  panel: left("panels", "editor"),
  "panel-collapse": left("panels", "editor"),
  "panel-retry": left("panels", "editor"),
  "panel-ask-again": left("panels", "editor"),
  "panel-remove": left("panels", "first-mate"),
  "remove-panel": left("panels", "editor"),
  "panel-allow": left("panels", "editor"),
  "project-panel-apply": left("panels", "editor"),
  "project-panel-set": left("panels", "editor"),
  "plugin-consent": left("panels", "card"),

  // Keyboard
  keys: left("keyboard", "window", "keyboard-preset", ["keyboard-prefix"]),
  "overlay-key": left("keyboard", "window", "keyboard-card-overlay"),
  "key-reminders": left("keyboard", "window", "keyboard-reminders", ["keyboard-typing-mark"]),
  hats: left("keyboard", "here", "cursorless", [
    "cursorless-show-on-start",
    "cursorless-colors",
    "cursorless-shapes",
    "cursorless-stability",
  ]),
  "hats-type-at-cursor": offer("keyboard", { place: "cursorless-type-at-cursor" }),
  "hats-empty-boxes": offer("keyboard", {
    place: "cursorless-empty-boxes",
    also: ["cursorless-no-hint-box", "cursorless-hat-writes"],
    labels: { noHintBox: "no-hint-box", hatWrites: "hat-writes" },
  }),
  "hats-line-height": offer("keyboard", { place: "cursorless-line-height" }),
  "cursorless-card-cursor": offer("keyboard", { place: "cursorless-card-cursor" }),
  "cursorless-cheatsheet": offer("keyboard", { place: "cursorless-cheatsheet" }),
  "cursorless-engine": offer("keyboard", { place: "cursorless-separators" }),
  "line-enders": offer("keyboard", { place: "line-enders", also: ["line-ender-words"] }),
  "card-button-words": offer("keyboard", { place: "card-button-words" }),
  "window-title-names-view": offer("keyboard", { place: "window-title-names-view" }),
  "next-tab-follows-view": offer("keyboard", { place: "next-tab-follows-view" }),

  // Projects
  "project-settings": left("projects", "here"),
  "project-setup": left("projects", "at-computer"),
  "repo-offer-folder": left("projects", "at-computer"),
  "projects-folder": left("projects", "at-computer"),
  "project-remove": offer("projects", { targets: { repoId: "repo" }, ...sure }),
  "project-name": offer("projects", { targets: { projectId: "project" } }),
  "project-runs-on": offer("projects", { targets: { repoId: "repo", deviceId: "placement" } }),
  "project-move": left("projects", "editor"),
  "project-tags": left("projects", "editor"),
  "project-tag-check": left("projects", "editor"),
  "project-stages": left("projects", "editor"),
  "project-file-apply": left("projects", "editor"),
  "show-project-map": left("projects", "opens"),
  "project-batch-control": left("projects", "here"),
  "project-batch-answer": left("projects", "first-mate"),
  "ask-first-merge": left("projects", "card"),
  "task-interrupt": left("projects", "task"),

  // Intelligence
  "firstmate-model": left("subscriptions", "editor", "firstmate-model"),
  "firstmate-account": offer("subscriptions", { targets: { accountId: "own-account" } }),
  "model-pins": left("subscriptions", "editor"),
  "crew-slots": offer("subscriptions", { targets: { key: "model" } }),
  "crew-speed": offer("subscriptions", { targets: { key: "model" } }),
  "crew-reasoning": offer("subscriptions", { targets: { key: "model" } }),
  "crew-simple-only": offer("subscriptions", { targets: { key: "model" } }),
  "crew-slots-reset": offer("subscriptions", { targets: { provider: "provider" }, ...sure }),
  "persistent-reasoning": offer("subscriptions", { targets: { key: "model" } }),
  "model-use-when": left("subscriptions", "editor"),
  "decision-model": left("subscriptions", "editor"),
  "decision-key": left("subscriptions", "credential"),
  "decision-egress": offer("subscriptions", {
    targets: { provider: "decision-provider" },
    agrees: ["enabled"],
  }),
  "decision-use-on": left("subscriptions", "asks-first"),
  "decision-use-off": offer("subscriptions", { targets: { use: "decision-use" } }),
  "refresh-usage": offer("subscriptions"),
  "account-sign-in": left("subscriptions", "credential"),
  "device-sign-in": left("subscriptions", "credential"),
  "device-sign-out": offer("subscriptions", { ...account, ...sure }),
  "custom-connection": left("subscriptions", "credential"),
  "custom-connection-file": left("subscriptions", "at-computer"),
  "account-rename": offer("subscriptions", account),
  "account-pause": offer("subscriptions", account),
  "account-prefer": offer("subscriptions", {
    targets: { provider: "provider", accountId: "account", deviceId: "device" },
  }),
  "account-use-on": left("subscriptions", "editor"),
  "account-use-when": left("subscriptions", "editor"),
  "account-keep-going": offer("subscriptions", account),
  "account-budget": left("subscriptions", "editor"),
  "account-use-reset": offer("subscriptions", { ...account, ...sure }),
  "account-use-saved-resets": offer("subscriptions", account),
  "account-disconnect": offer("subscriptions", { ...account, ...sure }),
  "models-check": offer("subscriptions", account),
  "allowance-reader-offer": left("subscriptions", "first-mate"),
  "allowance-reader-set": left("subscriptions", "at-computer"),
  "allowance-reader-check": left("subscriptions", "at-computer"),
  "recommendation-tool-set": left("subscriptions", "at-computer", "recommendation-tool"),
  "claude-tokens-change": left("subscriptions", "at-computer", "claude-token-folder"),
  "install-client": offer("subscriptions", { ...device, ...sure }),
  "spent-start": left("subscriptions", "card"),
  "early-reset": offer("subscriptions", { place: "early-reset" }),
  "saved-token-first": offer("subscriptions", { place: "saved-token-first" }),
  "model-account-rules": offer("subscriptions", { place: "model-account-rules" }),
  "allowed-models": left("subscriptions", "editor"),
  "model-only-on": left("subscriptions", "editor"),
  "cost-limit": left("subscriptions", "editor", "cost-limit"),
  "personal-resources": offer("subscriptions", { place: "personal-resources" }),
  "summary-point": offer("subscriptions", { place: "summary-point" }),
  "usage-connection-remove": offer("subscriptions", sure),
  "web-search-set": offer("subscriptions", { labels: { "args.0": "service", "args.1": "on" } }),
  "web-search-remove": offer("subscriptions", { labels: { "args.0": "service" }, ...sure }),
  "image-generation-set": offer("subscriptions", { labels: { "args.0": "plan", "args.1": "on" } }),
  "video-generation-set": offer("subscriptions", {
    labels: { "args.0.grok": "grok", "args.0.model": "model" },
    from: { "args.0.grok": "allowed", "args.0.model": "model" },
  }),
  "voice-service": offer("subscriptions", {
    place: "voice-service",
    also: ["voice-service-filter"],
    ...sure,
  }),
  "live-voice-model": left("subscriptions", "asks-first"),
  "live-voice-off": offer("subscriptions"),
  "live-voice-style": offer("subscriptions", {
    labels: { "speaker.speaker": "voice" },
    from: {
      "speaker.source": "picked.source",
      "speaker.model": "picked.model",
      "speaker.speaker": "picked.speaker",
    },
    targets: { "speaker.speaker": "live-voice-speaker" },
    // The computer keeps a voice for one model, and lists the voices of the model calls use now alone.
    carried: { "speaker.source": "speaker.speaker", "speaker.model": "speaker.speaker" },
  }),
  "call-end": left("subscriptions", "here"),
  "sign-in-cancel": left("subscriptions", "flow"),
  "custom-connection-check": left("subscriptions", "flow"),
  "custom-connection-recheck": left("subscriptions", "flow"),
  "custom-connection-discover": left("subscriptions", "flow"),
  "custom-connection-cancel": left("subscriptions", "flow"),
  "device-sign-in-cancel": left("subscriptions", "flow"),
  "device-custom-connection-check": left("subscriptions", "flow"),
  "device-custom-connection-recheck": left("subscriptions", "flow"),
  "device-custom-connection-discover": left("subscriptions", "flow"),
  "device-custom-connection-cancel": left("subscriptions", "flow"),

  // Runbooks
  runbook: left("runbooks", "here"),
  "runbook-apply": left("runbooks", "here"),
  "runbook-copy": left("runbooks", "at-computer"),
  "added-update": left("runbooks", "here"),
  "added-turn-on": left("runbooks", "here"),

  // Usage
  "usage-unit": offer("usage"),

  // Automation
  "automation-edit": left("automation", "editor"),
  "automation-state": left("automation", "here"),
  "automation-pause-all": left("automation", "here"),
  "automation-apply": left("automation", "here"),
  "automation-notes": offer("automation", automation),
  "automation-delete": offer("automation", { ...automation, ...sure }),
  "kept-job-remove": offer("automation", { ...keptJob, ...sure }),
  "kept-job-check": offer("automation", keptJob),
  "kept-job-forget": left("automation", "asks-first"),

  // Integrations
  "tool-activity": offer("integrations"),
  "inbox-link": offer("integrations", { also: ["inbox"] }),
  "command-crew-set": offer("integrations", argSwitch),
  "integration-add": left("integrations", "credential"),
  "integration-add-mcp": left("integrations", "at-computer"),
  "integration-key": left("integrations", "credential"),
  "integration-remove": offer("integrations", { ...integration, ...sure }),
  "integration-check": offer("integrations", integration),
  "integration-settings": left("integrations", "editor"),
  "integration-action-rule": left("integrations", "editor"),
  "integration-group-rule": offer("integrations", integration),
  "integration-forget-place": left("integrations", "editor"),
  "integration-sign-in-cancel": left("integrations", "flow"),
  "forge-sign-in-cancel": left("integrations", "flow"),
  "forge-sign-out": left("integrations", "editor"),
  "forge-commit-identity": left("integrations", "editor"),
  "device-forge-sign-in": left("integrations", "credential"),
  "private-site-allow": offer("integrations"),
  "private-site-remove": offer("integrations", { targets: { site: "private-site" }, ...sure }),
  "website-sign-in-remove": offer("integrations", {
    targets: { site: "website-sign-in", deviceId: "device" },
    ...sure,
  }),
  "website-sign-ins-remove-all": offer("integrations", { ...device, ...sure }),
  "browser-ask-answer": left("integrations", "card"),
  "browser-sign-ins-automatic": left("integrations", "editor"),
  "connector-pause": offer("integrations", {
    targets: { "args.0": "connector" },
    labels: { "args.0": "program", "args.1": "paused" },
  }),
  "connector-remove": offer("integrations", {
    targets: { "args.0": "connector" },
    labels: { "args.0": "program" },
    ...sure,
  }),
  "connector-allowed": left("integrations", "editor"),
  "connector-answer-link": left("integrations", "editor"),
  "connector-zoom": offer("integrations", argSwitch),
  "connector-batch": offer("integrations", argSwitch),
  "connector-usage": offer("integrations", argSwitch),
  "connector-accounts": offer("integrations", argSwitch),
  "connector-moves": offer("integrations", argSwitch),
  "open-log": left("integrations", "opens"),
  "listing-add": left("community", "here", undefined, ["community-runbooks", "community-panels"]),
  "card-link-create": left("integrations", "here"),
  "card-link-update": left("integrations", "here"),
  "card-link-end": left("integrations", "here"),
  "card-link-show-decision": left("integrations", "here"),
  "card-link-note-remove": left("integrations", "here"),

  // Secrets: answered only to a computer's own window, never to a phone (docs/view.md).
  "secrets-page": left("secrets", "secrets"),
  "secret-end-read": left("secrets", "secrets"),
  "secret-cancel-use": left("secrets", "secrets"),
  "secret-end-allowance": left("secrets", "secrets"),
  "secret-rule-remove": left("secrets", "secrets"),
  "secret-always": left("secrets", "secrets"),
  "secret-forget": left("secrets", "secrets"),

  // Devices
  "device-invite": left("devices", "credential"),
  "device-remove": offer("devices", { ...device, ...sure }),
  "device-rename": offer("devices", device),
  "device-hours": left("devices", "editor"),
  "device-keep": offer("devices", device),
  "device-restart": offer("devices", { ...device, ...sure }),
  "device-fix-work": offer("devices", device),
  "device-try-again": offer("devices", device),
  "device-update": left("devices", "opens"),
  "device-update-app": offer("devices", {
    targets: { "args.0": "device" },
    labels: { "args.0": "computer" },
  }),
  "device-update-later": offer("devices", {
    targets: { "args.0": "device" },
    labels: { "args.0": "computer" },
  }),
  "device-carry-on": offer("devices", {
    targets: { "args.0": "device", "args.1": "device" },
    labels: { "args.0": "computer", "args.1": "to-computer" },
    ...sure,
  }),
  "device-ability": left("devices", "asks-first"),
  "device-scheduler": left("devices", "asks-first"),
  "standby-keep": left("devices", "asks-first"),
  "copy-stop": offer("devices", { ...device, ...sure }),
  "device-address": left("devices", "opens"),
  "device-added-address": left("devices", "opens"),
  "device-change-address": left("devices", "credential"),
  "device-tailscale": left("devices", "credential"),
  "tailscale-logout": left("devices", "credential"),
  "device-home-at-cancel": left("devices", "flow"),
  "home-move": left("devices", "at-computer"),
  "home-move-cancel": offer("devices"),
  "home-move-start-here": left("devices", "at-computer"),
  "home-move-look-for-space": left("devices", "flow"),
  "keep-home": left("devices", "at-computer"),
  "browser-remove": left("devices", "editor"),
  "browser-tailscale-certificate": offer("devices"),
};

/**
 * Settings the computer's own Settings has that neither list names, since no
 * line of the catalog and no act runs them: each left out with its ground,
 * by a name of its own, titled by its row there or by its own message.
 */
export const WHOLE_SETTINGS_BESIDE: Readonly<Record<string, WholeLeft>> = {
  "reset-infinitary": left("general", "there", "reset-infinitary"),
  "local-seat": left("general", "there", "local-seat", ["local-seat-url", "local-seat-model"]),
  "keyboard-call-mute": left("keyboard", "window", "keyboard-call-mute"),
  "usage-connection": left("subscriptions", "credential", "usage-connection"),
  "web-search-add": left("subscriptions", "credential"),
  "live-voice-key": left("subscriptions", "credential"),
  "claude-setup-token": left("subscriptions", "credential"),
  "runbooks-folder": left("runbooks", "at-computer", "runbooks-folder"),
  "delete-inbox-notes": left("integrations", "there", "delete-inbox-notes"),
  "secrets-on-copy": left("secrets", "secrets"),
  "browser-pair": left("devices", "credential"),
  // While it is on, anyone who has the address reaches the first mate's page.
  "browser-any-device": left("devices", "at-computer"),
  "device-log-link": left("devices", "credential"),
};

/** Rows of the computer's Settings that keep nothing to change: what a policy set, a version, a link out. */
export const WHOLE_ROWS_NOT_SETTINGS: readonly string[] = [
  "version",
  "claude-policy-crew",
  "claude-policy-first-mate",
  "community-github",
  "community-discord",
  "community-x",
];
