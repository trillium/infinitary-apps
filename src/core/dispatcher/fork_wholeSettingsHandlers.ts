import { ACTIONS, type ActionLine, type ActionName } from "@shared/actions";
import { AMBIENT_STYLES } from "@shared/ambientStyles";
import { BUILT_IN_THEME_IDS, BUILT_IN_THEMES } from "@shared/colorThemes";
import { SPEED_NAMES } from "@shared/crewSpeed";
import { type DeviceKind, deviceRunsWork } from "@shared/devices";
import type { AccountModelRulesView } from "@shared/fork_accountModels";
import {
  type ShapedField,
  shapedFields,
  valueAt,
  valueFromFields,
  WHOLE_SETTINGS_SECTIONS,
  type WholeField,
  type WholeLeftOut,
  type WholeSection,
  type WholeSetting,
  type WholeSettings,
  type WholeSettingsChange,
  type WholeSettingsChanged,
} from "@shared/fork_wholeSettings";
import {
  WHOLE_DEFAULT_LABELS,
  WHOLE_SETTINGS_BESIDE,
  WHOLE_SETTINGS_TABLE,
  type WholeGround,
  type WholeLabel,
  type WholeOffer,
  type WholeTarget,
} from "@shared/fork_wholeSettingsTable";
import { inLanguage } from "@shared/i18n/current";
import { formatDateTime, formatList, formatNumber } from "@shared/i18n/format";
import {
  isPseudoLanguage,
  ownLanguageName,
  resolveLanguage,
  SOURCE_LANGUAGE,
} from "@shared/i18n/languages";
import { loadLanguage } from "@shared/i18n/load";
import { CATALOG_LANGUAGES, MESSAGES } from "@shared/i18n/messages.generated";
import {
  type CoreInvokeChannel,
  invokeContract,
  PERSON_HERE_CHANNELS,
  PROGRAM_ONLY_CHANNELS,
} from "@shared/ipc";
import { AUTOMATIC_COMPUTER, AUTOMATIC_WORD } from "@shared/placement";
import { catalogEntry } from "@shared/providers";
import { CLOUD } from "@shared/runsIn";
import { SETTINGS_PLACES } from "@shared/settingsPlaces";
import { videoModelLabel } from "@shared/videoModelLabel";
import { WEB_SEARCH_SOURCE_NAMES } from "@shared/webSearch";
import { needsReadback, PURGE_SAYS } from "@shared/wordsAuthority";
import { z } from "zod";
import { askedFromTheCommand } from "../askedFromTheCommand";
import { type AdminAct, type AdminActContext, adminAct } from "../connector/fork_adminActs";
import type { CoreDispatch } from "../dispatcher";
import { actionRequest, actionValue } from "../pi/appTools";

/**
 * Fork: every setting as rows a paired phone draws, and one row's change
 * (docs/helper/fork_whole-settings.md). The rows come from the action
 * catalog and the acts outside it, by `WHOLE_SETTINGS_TABLE`; a change sends
 * the request the setting's own control in Settings sends, as the captain,
 * so its handler's checks, its Activity line and its refusals are the ones a
 * press in Settings meets. Only a setting the table offers runs.
 */

type Json = Record<string, unknown>;
/**
 * A choice by the id a phone sends back and the word it shows. One from a
 * computer's own list also holds what its request names it by (`key`) and
 * that computer, so the same account or site on two computers is two choices.
 */
type Option = { id: string; word: string; key?: string; deviceId?: string };
type Named = () => string;

const SECTION_TITLES: Record<WholeSection, Named> = {
  general: MESSAGES.panelSettingsGeneral,
  appearance: MESSAGES.panelSettingsAppearance,
  panels: MESSAGES.panelSettingsPanels,
  keyboard: MESSAGES.panelSettingsKeyboard,
  projects: MESSAGES.panelSettingsProjects,
  subscriptions: MESSAGES.panelSettingsIntelligence,
  runbooks: MESSAGES.panelSettingsRunbooks,
  usage: MESSAGES.panelSettingsUsage,
  automation: MESSAGES.panelSettingsAutomation,
  integrations: MESSAGES.panelSettingsIntegrations,
  secrets: MESSAGES.panelSettingsSecrets,
  devices: MESSAGES.panelSettingsDevices,
  community: MESSAGES.panelSettingsCommunity,
};

/** `account-pause` as the middle of a message's name: `AccountPause`. */
function pascal(id: string): string {
  return id
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function message(name: string): Named | undefined {
  return Object.hasOwn(MESSAGES, name)
    ? (MESSAGES as unknown as Record<string, Named>)[name]
    : undefined;
}

/** The message that names a setting where no row of the computer's Settings does. */
export function wholeTitleMessage(id: string): string {
  return `forkWholeT${pascal(id)}`;
}
export function wholeLabelMessage(label: WholeLabel): string {
  return `forkWholeL${pascal(label)}`;
}
export function wholeWhyMessage(ground: WholeGround): string {
  return `forkWholeWhy${pascal(ground)}`;
}

/** A setting's name: its row's title in the computer's Settings, its act's label, or its own message. */
function titleOf(id: string, place: string | undefined): string {
  const row = place ? SETTINGS_PLACES.find((one) => one.item === place) : undefined;
  if (row) return row.title();
  const act = adminAct(id);
  if (act) return act.label();
  return message(wholeTitleMessage(id))?.() ?? id;
}

function isAction(id: string): id is ActionName {
  return Object.hasOwn(ACTIONS, id);
}

/** A setting's value shape as fields, or undefined when it takes an editor of its own. */
export function wholeFieldsOf(id: string): ShapedField[] | undefined {
  const value = isAction(id) ? (ACTIONS[id] as ActionLine).value : adminAct(id)?.value;
  if (!value) return undefined;
  return shapedFields(z.toJSONSchema(value, { io: "input", unrepresentable: "any" }));
}

function schemaOf(id: string): unknown {
  const value = isAction(id) ? (ACTIONS[id] as ActionLine).value : adminAct(id)?.value;
  return value ? z.toJSONSchema(value, { io: "input", unrepresentable: "any" }) : {};
}

type Words = (choice: string) => string | undefined;
const words =
  (each: Readonly<Record<string, Named>>): Words =>
  (choice) =>
    Object.hasOwn(each, choice) ? each[choice]?.() : undefined;
const names =
  (each: Readonly<Record<string, string>>): Words =>
  (choice) =>
    Object.hasOwn(each, choice) ? each[choice] : undefined;
const LEVELS = words({
  premium: MESSAGES.uiSlotPremium,
  high: MESSAGES.uiSlotHigh,
  medium: MESSAGES.uiSlotMedium,
  low: MESSAGES.uiSlotLow,
});
const SEARCH_SERVICES = names(WEB_SEARCH_SOURCE_NAMES);

/**
 * Each choice in the words the computer's own Settings shows it in, by
 * setting and field: the same catalog message, or the product's own name
 * where Settings shows one. A choice is never worded from its id.
 */
const CHOICE_WORDS: Readonly<Record<string, Words>> = {
  "crew-actions.pick": words({
    full: MESSAGES.settingsCrewActionsFull,
    auto: MESSAGES.settingsCrewActionsAuto,
    ask: MESSAGES.settingsCrewActionsAsk,
  }),
  "kept-files.length": words({
    week: MESSAGES.settingsGeneralKeptFilesWeek,
    "30-days": MESSAGES.settingsGeneralKeptFiles30Days,
    "90-days": MESSAGES.settingsGeneralKeptFiles90Days,
    year: MESSAGES.settingsGeneralKeptFilesYear,
    forever: MESSAGES.settingsGeneralKeptFilesForever,
  }),
  "delete-outside.kind": words({
    google: MESSAGES.settingsOutsideDataGoogleContent,
    x: MESSAGES.settingsOutsideDataXContent,
  }),
  "home-update-channel.args.0": words({
    stable: MESSAGES.updateChannelStable,
    alpha: MESSAGES.updateChannelAlpha,
  }),
  "window-size.size": (choice) => `${choice}%`,
  "card-size.size": words({
    usual: MESSAGES.settingsAppearanceCardUsual,
    wide: MESSAGES.settingsAppearanceCardWide,
    full: MESSAGES.settingsAppearanceCardFull,
    maximized: MESSAGES.settingsAppearanceCardMaximized,
  }),
  "card-view.view": words({ stack: MESSAGES.uiCardListStack, list: MESSAGES.uiCardListShow }),
  "crew-labels.label": words({
    model: MESSAGES.settingsAppearanceCrewLabelsModel,
    key: MESSAGES.settingsAppearanceCrewLabelsKey,
    short: MESSAGES.settingsAppearanceCrewLabelsShort,
    off: MESSAGES.settingsAppearanceCrewLabelsOff,
  }),
  "crew-grouping.grouping": words({
    computer: MESSAGES.settingsAppearanceCrewGroupingComputer,
    project: MESSAGES.settingsAppearanceCrewGroupingProject,
    none: MESSAGES.settingsAppearanceCrewGroupingNone,
  }),
  "font.slot": words({
    app: MESSAGES.settingsFontApp,
    reading: MESSAGES.settingsFontReading,
    code: MESSAGES.settingsFontCode,
  }),
  "tradeoff-chart.chart": words({
    bars: MESSAGES.settingsAppearanceTradeoffChartBars,
    radar: MESSAGES.settingsAppearanceTradeoffChartRadar,
  }),
  "crew-slots.slot": LEVELS,
  "crew-reasoning.slot": LEVELS,
  "persistent-reasoning.slot": LEVELS,
  "crew-speed.speed": names(SPEED_NAMES),
  "crew-reasoning.level": words({
    low: MESSAGES.settingsReasoningLow,
    medium: MESSAGES.settingsReasoningMedium,
    high: MESSAGES.settingsReasoningHigh,
    xhigh: MESSAGES.settingsReasoningExtraHigh,
    max: MESSAGES.settingsReasoningMax,
  }),
  "account-prefer.end": words({
    hour: MESSAGES.settingsUseWhenMenuPreferHour,
    switched: MESSAGES.settingsSubscriptionsMenuPrefer,
  }),
  "install-client.client": words({
    claude: MESSAGES.accountsInstallClaude,
    codex: MESSAGES.accountsInstallCodex,
  }),
  "summary-point.point": (choice) =>
    choice === "automatic"
      ? MESSAGES.settingsSummaryPointAutomatic()
      : choice === "model"
        ? MESSAGES.settingsSummaryPointModelLimit()
        : MESSAGES.settingsSummaryPointTokens({ tokens: formatNumber(Number(choice)) }),
  "web-search-set.args.0": SEARCH_SERVICES,
  "web-search-remove.args.0": SEARCH_SERVICES,
  // i18n-exempt: each plan's own name, as Settings lists it
  "image-generation-set.args.0": names({ codex: "Codex", grok: "Grok" }),
  "video-generation-set.args.0.model": (choice) =>
    choice === "full" || choice === "lite" ? videoModelLabel(choice) : undefined,
  "voice-service.filter": words({
    service: MESSAGES.forkVoiceServiceFilterService,
    on: MESSAGES.forkVoiceServiceFilterOn,
    off: MESSAGES.forkVoiceServiceFilterOff,
  }),
  "live-voice-style.pace": words({
    slower: MESSAGES.settingsLiveVoicePaceSlower,
    standard: MESSAGES.settingsLiveVoicePaceStandard,
    faster: MESSAGES.settingsLiveVoicePaceFaster,
  }),
  "live-voice-style.wait": words({
    standard: MESSAGES.settingsLiveVoiceWaitStandard,
    longer: MESSAGES.settingsLiveVoiceWaitLonger,
  }),
  "hats-empty-boxes.noHintBox": words({
    name: MESSAGES.settingsKeyboardCursorlessNoHintBoxName,
    tag: MESSAGES.settingsKeyboardCursorlessNoHintBoxTag,
    bare: MESSAGES.settingsKeyboardCursorlessNoHintBoxBare,
  }),
  "hats-empty-boxes.hatWrites": words({
    "message-boxes": MESSAGES.settingsKeyboardCursorlessHatWritesMessageBoxes,
    "every-box": MESSAGES.settingsKeyboardCursorlessHatWritesEveryBox,
  }),
  "usage-unit.unit": words({
    tokens: MESSAGES.settingsUsageUnitTokens,
    usd: MESSAGES.settingsUsageUnitUsd,
  }),
  "integration-group-rule.effect": words({
    reads: MESSAGES.settingsIntegrationsGroupReads,
    changes: MESSAGES.settingsIntegrationsGroupChanges,
    sends: MESSAGES.settingsIntegrationsGroupSends,
  }),
};

/** A choice's words on the page, or undefined where the setting's field has none for it. */
export function wholeChoiceWord(
  id: string,
  field: string,
  choice: string | number,
): string | undefined {
  return CHOICE_WORDS[`${id}.${field}`]?.(String(choice));
}

/** What no value means for a field, where one word for every field would mislead. */
const NONE_WORDS: Readonly<Record<string, Named>> = {
  "language.language": MESSAGES.forkWholeNoneLanguage,
  "firstmate-account.accountId": MESSAGES.settingsSubscriptionsNotChosenYet,
  "account-prefer.accountId": MESSAGES.forkWholeNonePreferred,
  "project-runs-on.deviceId": MESSAGES.forkWholeNoneRunsOn,
  "crew-reasoning.level": MESSAGES.settingsReasoningAuto,
  "font.font": MESSAGES.forkWholeNoneFont,
  "device-rename.name": MESSAGES.forkWholeNoneName,
  "live-voice-style.speaker.speaker": MESSAGES.forkWholeNoneVoice,
};

/** The lists each kind of choice is read from; a language's is the catalog's own, read from nowhere. */
const TARGET_READS: Record<WholeTarget, readonly CoreInvokeChannel[]> = {
  // The first mate's own accounts, then each other computer's.
  account: ["inf:accounts:list", "inf:devices:sign-ins"],
  "own-account": ["inf:accounts:list"],
  device: ["inf:devices:list"],
  placement: ["inf:devices:list", "inf:integrations:list"],
  repo: ["inf:repos:list"],
  project: ["inf:projects:list"],
  model: ["inf:models:slots"],
  provider: ["inf:auth:providers"],
  integration: ["inf:integrations:list"],
  automation: ["inf:automation:list"],
  "kept-job": ["inf:automation:kept"],
  "private-site": ["inf:browser:private-sites"],
  connector: ["inf:integrations:list"],
  "decision-use": ["inf:settings:decisions"],
  "decision-provider": ["inf:settings:decisions"],
  "website-sign-in": ["inf:browser:sign-ins"],
  "ambient-style": ["inf:settings:appearance:get"],
  "live-voice-speaker": ["inf:settings:live-voice"],
  language: [],
  theme: ["inf:settings:appearance:get"],
};

function named(list: unknown, id = "id", ...from: string[]): Option[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((one: Json) => {
    const key = one?.[id];
    if (typeof key !== "string" || !key) return [];
    const word = from.map((name) => one[name]).find((text) => typeof text === "string" && text);
    return [{ id: key, word: typeof word === "string" ? word : key }];
  });
}

/** A choice listed twice is one choice: the first naming of it stands. */
function once(options: Option[]): Option[] {
  const seen = new Set<string>();
  return options.filter((one) => !seen.has(one.id) && seen.add(one.id));
}

/** A choice by its own name, as the list that holds it names it. */
const plainly = (key: string, word: string): Option => ({ id: key, word });

/**
 * A choice a computer's own list holds: its id joins what its request names it
 * by with that computer, which the change is then sent to (`sentAs`).
 */
const keptOn =
  (deviceId: string) =>
  (key: string, word: string): Option => ({ id: `${key}@${deviceId}`, word, key, deviceId });

/** An account as its list holds it, with the choice that names it on the page. */
type AccountRow = { id: string; label: string; provider: string; computer: string; choice: Option };

/** An account as a choice and a sentence name it: its label, its provider and, on another computer, that computer. */
function accountWords(row: Omit<AccountRow, "choice">): string {
  return [row.label, row.provider, row.computer].filter(Boolean).join(" · ") || row.id;
}

/** Every account a row can name: the first mate's own, then each other computer's, by that computer's name. */
function accountRows([own, computers]: readonly unknown[]): AccountRow[] {
  const row = (one: Json, computer: string, choice: typeof plainly): AccountRow[] => {
    if (typeof one?.id !== "string" || !one.id) return [];
    const account = {
      id: one.id,
      label: typeof one.label === "string" ? one.label : "",
      provider:
        typeof one.providerId === "string"
          ? (catalogEntry(one.providerId)?.name ?? one.providerId)
          : "",
      computer,
    };
    return [{ ...account, choice: choice(one.id, accountWords(account)) }];
  };
  return [
    ...(Array.isArray(own) ? own.flatMap((one: Json) => row(one, "", plainly)) : []),
    ...(Array.isArray(computers)
      ? computers.flatMap((computer: Json) => {
          const accounts = (computer?.signIns as Json | null | undefined)?.accounts;
          return Array.isArray(accounts)
            ? accounts.flatMap((one: Json) =>
                row(one, String(computer.name ?? ""), keptOn(String(computer.deviceId ?? ""))),
              )
            : [];
        })
      : []),
  ];
}

/** The choices the computer's lists give a field: each thing's id and the name Settings shows it under. */
function targetOptions(target: WholeTarget, reads: readonly unknown[]): Option[] {
  const read = reads[0];
  const view = (read ?? {}) as Json;
  switch (target) {
    case "account":
    case "own-account":
      return once(accountRows(reads).map((row) => row.choice));
    case "device":
    case "repo":
    case "project":
      return named(read, "id", "name", "title");
    case "placement": {
      // A phone or a browser runs no task, and with no computer to name Automatic has nothing to choose between.
      const computers = named(
        Array.isArray(read) ? read.filter((one: Json) => one?.kind !== "view") : [],
        "id",
        "name",
      );
      // Offered as the computer's Settings offers it (ProjectCloud.tsx): an account is connected, or one can be.
      const accounts = (reads[1] ?? {}) as Json;
      const cloud =
        (Array.isArray(accounts.integrations) &&
          accounts.integrations.some((one: Json) => one?.cloud !== undefined)) ||
        (Array.isArray(accounts.addable) &&
          accounts.addable.some((one: Json) => one?.kind === "cloud-sandboxes"));
      return [
        ...(computers.length
          ? [{ id: AUTOMATIC_COMPUTER, word: AUTOMATIC_WORD }, ...computers]
          : []),
        ...(cloud ? [{ id: CLOUD, word: MESSAGES.settingsProjectsRunsInCloud() }] : []),
      ];
    }
    case "provider":
      return named(read, "id", "name");
    case "model":
      return [...((view.models as Json[]) ?? []), ...((view.byName as Json[]) ?? [])].flatMap(
        (model) =>
          typeof model.provider === "string" && typeof model.id === "string"
            ? [
                {
                  id: `${model.provider}/${model.id}`,
                  word: `${String(model.providerLabel ?? model.provider)} · ${String(model.label ?? model.id)}`,
                },
              ]
            : [],
      );
    case "integration":
      return named(view.integrations, "id", "name");
    case "connector":
      return named(view.connectors, "name", "name");
    case "automation":
      return named(view.rules, "id", "name");
    case "kept-job":
      return named(view.jobs, "id", "label");
    case "private-site":
      return Array.isArray(view.sites)
        ? view.sites.flatMap((site) => (typeof site === "string" ? [{ id: site, word: site }] : []))
        : [];
    case "decision-use":
      // A use that is always on has no switch, and one that is off has nothing to turn off.
      return named(
        Array.isArray(view.uses)
          ? view.uses.filter((use: Json) => use?.kind !== "always-on" && use?.on !== false)
          : [],
        "id",
        "name",
      );
    case "decision-provider": {
      // Only a provider that is allowed now can be turned off, which is all a phone does here.
      const egress = ((view.settings as Json | undefined)?.egress ?? {}) as Record<string, Json>;
      const natives = named(view.natives, "id", "name");
      return Object.entries(egress).flatMap(([provider, kept]) =>
        kept?.enabled === true
          ? [
              {
                id: provider,
                word:
                  natives.find((one) => one.id === provider)?.word ??
                  catalogEntry(provider)?.name ??
                  provider,
              },
            ]
          : [],
      );
    }
    case "website-sign-in": {
      const sites = (list: unknown, choice: typeof plainly, computer: string): Option[] =>
        Array.isArray(list)
          ? list.flatMap((one: Json) =>
              typeof one?.site === "string"
                ? [choice(one.site, [one.site, computer].filter(Boolean).join(" · "))]
                : [],
            )
          : [];
      return once([
        ...sites(view.signIns, plainly, ""),
        ...(Array.isArray(view.computers)
          ? view.computers.flatMap((computer: Json) =>
              sites(
                computer?.signIns,
                keptOn(String(computer?.deviceId ?? "")),
                String(computer?.name ?? ""),
              ),
            )
          : []),
      ]);
    }
    case "ambient-style":
      return [
        ...AMBIENT_STYLES.map((id) => ({
          id,
          word: message(`settingsSoundStyle${pascal(id)}`)?.() ?? id,
        })),
        ...named(view.ambientOwnStyles, "id", "name"),
      ];
    case "live-voice-speaker":
      // The computer lists the voices of the model calls use now, and of no other.
      return named(
        ((view.style as Json | undefined)?.pick as Json | undefined)?.speakers,
        "id",
        "name",
      );
    case "language":
      return CATALOG_LANGUAGES.filter((tag) => !isPseudoLanguage(tag)).map((tag) => ({
        id: tag,
        word: ownLanguageName(tag),
      }));
    case "theme":
      return [
        { id: "dark", word: MESSAGES.settingsAppearanceThemeDark() },
        { id: "light", word: MESSAGES.settingsAppearanceThemeLight() },
        ...BUILT_IN_THEME_IDS.map((id) => ({ id, word: BUILT_IN_THEMES[id].name })),
        ...named(view.ownColorThemes, "id", "name"),
      ];
  }
}

/** What one setting's row is built from, read before any of it is worded. */
type Facts = {
  id: string;
  entry: WholeOffer;
  fields: ShapedField[];
  /** The setting's own reading as its request answers it, which a line's readback is worded from. */
  read: unknown;
  current: Json | undefined;
  /** What each listed field's choices are read from, worded once the page's language is known. */
  lists: Record<string, readonly unknown[]>;
  danger: boolean;
};

async function reading(
  dispatch: CoreDispatch,
  reads: Map<string, Promise<unknown>>,
  channel: CoreInvokeChannel,
): Promise<unknown> {
  let read = reads.get(channel);
  if (!read) {
    // A list the computer cannot answer here leaves its field with nothing to choose, and its setting on the page.
    read = (dispatch(channel, []) as Promise<unknown>).catch(() => undefined);
    reads.set(channel, read);
  }
  return read;
}

/**
 * The requests the page sends that a paired view may not ask itself, since
 * each is the first mate's computer's own (`reach: "home"`): the look of its
 * window and whether it starts at login. The page reaches them as the first
 * mate does on the captain's words, in the core, and no other.
 */
export const WHOLE_HOME_CHANNELS: readonly string[] = [
  "inf:presence:set",
  "inf:settings:appearance:set",
];

/**
 * Whether a row may send this request: one a paired device may ask itself, a
 * read, or one of the two above. Never one only a window's own program or
 * the person at the computer asks, whatever a row names.
 */
export function wholeReaches(channel: string): boolean {
  if (!Object.hasOwn(invokeContract, channel)) return false;
  const known = channel as CoreInvokeChannel;
  if (PROGRAM_ONLY_CHANNELS.has(known) || PERSON_HERE_CHANNELS.has(known)) return false;
  const { reach, effect } = invokeContract[known];
  return (
    reach === "views" ||
    (reach === "home" && effect === "read") ||
    WHOLE_HOME_CHANNELS.includes(channel)
  );
}

function actContext(dispatch: CoreDispatch): AdminActContext {
  return {
    // An act sends requests of its own choosing, so each is held to what a row may send.
    dispatch: (channel, args) =>
      wholeReaches(channel)
        ? (dispatch(channel as CoreInvokeChannel, args) as Promise<unknown>)
        : Promise.reject(new Error(MESSAGES.forkWholeNotOffered())),
    // The table offers no act of a window's own program, so none is asked of one from here.
    hostAct: () => Promise.reject(new Error(MESSAGES.forkWholeNotOffered())),
    style: () => "",
  };
}

/** A field the row never draws, as the computer holds it now. */
function carriedValue(entry: WholeOffer, current: Json | undefined, name: string): unknown {
  return current === undefined ? undefined : valueAt(current, entry.from?.[name] ?? name);
}

async function factsOf(
  dispatch: CoreDispatch,
  reads: Map<string, Promise<unknown>>,
  id: string,
  entry: WholeOffer,
): Promise<Facts | undefined> {
  const shaped = wholeFieldsOf(id);
  if (!shaped) return undefined;
  let read: unknown;
  let current: Json | undefined;
  let danger = entry.danger === true;
  if (isAction(id)) {
    const line: ActionLine = ACTIONS[id];
    if (line.current) {
      read = await reading(dispatch, reads, line.current as CoreInvokeChannel);
      try {
        current = read === undefined ? undefined : actionValue(id, read);
      } catch {
        current = undefined;
      }
    }
    danger ||= needsReadback(id);
  } else {
    const act = adminAct(id) as AdminAct;
    read = act.current ? await act.current(actContext(dispatch)).catch(() => undefined) : undefined;
    current = read as Json | undefined;
    danger ||= act.consent;
  }
  const unheld = Object.entries(entry.carried ?? {})
    .filter(([name]) => carriedValue(entry, current, name) === undefined)
    .map(([, drawn]) => drawn);
  const fields = shaped.filter(
    (field) =>
      !Object.hasOwn(entry.fixed ?? {}, field.name) &&
      !Object.hasOwn(entry.carried ?? {}, field.name) &&
      !unheld.includes(field.name),
  );
  const lists: Record<string, readonly unknown[]> = {};
  for (const [field, target] of Object.entries(entry.targets ?? {}))
    lists[field] = await Promise.all(
      TARGET_READS[target].map((channel) => reading(dispatch, reads, channel)),
    );
  return { id, entry, fields, read, current, lists, danger };
}

function labelOf(entry: WholeOffer, name: string): string {
  const leaf = name.split(".").at(-1) ?? name;
  const label = entry.labels?.[name] ?? WHOLE_DEFAULT_LABELS[leaf];
  return (label && message(wholeLabelMessage(label))?.()) ?? leaf;
}

/**
 * A field's value as the computer keeps it: the value where the reading
 * holds one its field can show, null where the reading says none, and
 * undefined where the row cannot tell, as with a switch of whichever account
 * is chosen.
 */
function keptValue(
  kind: WholeField["kind"],
  kept: unknown,
  options: Option[] | undefined,
  nullable: boolean,
): WholeField["value"] {
  if (kept === null) return nullable ? null : undefined;
  switch (kind) {
    case "switch":
      return typeof kept === "boolean" ? kept : undefined;
    case "number":
      return typeof kept === "number" ? kept : undefined;
    case "lines":
      return Array.isArray(kept) && kept.every((one) => typeof one === "string") ? kept : undefined;
    case "pick":
      return (typeof kept === "string" || typeof kept === "number") &&
        options?.some((one) => one.id === String(kept))
        ? String(kept)
        : undefined;
    case "text":
      return typeof kept === "string" ? kept : undefined;
  }
}

function worded(facts: Facts): WholeSetting {
  const { id, entry } = facts;
  const fields: WholeField[] = facts.fields.map((shaped) => {
    const at = entry.from?.[shaped.name] ?? shaped.name;
    const kept = facts.current === undefined ? undefined : valueAt(facts.current, at);
    const target = entry.targets?.[shaped.name];
    // A field with a list is chosen from it, an empty one too: no id is ever typed in its place.
    const listed = target ? targetOptions(target, facts.lists[shaped.name] ?? []) : undefined;
    const options =
      listed ??
      shaped.options?.map((one) => ({
        id: String(one),
        word: wholeChoiceWord(id, shaped.name, one) ?? String(one),
      }));
    const kind = listed ? "pick" : shaped.kind;
    const value = keptValue(kind, kept, options, shaped.nullable);
    return {
      name: shaped.name,
      title: labelOf(entry, shaped.name),
      kind,
      required: shaped.required,
      ...(shaped.nullable
        ? { none: (NONE_WORDS[`${id}.${shaped.name}`] ?? MESSAGES.forkWholeNone)() }
        : {}),
      ...(options && kind === "pick"
        ? { options: options.slice(0, 400).map((one) => ({ id: one.id, word: one.word })) }
        : {}),
      ...(shaped.min === undefined ? {} : { min: shaped.min }),
      ...(shaped.max === undefined ? {} : { max: shaped.max }),
      ...(shaped.whole === undefined ? {} : { whole: shaped.whole }),
      ...(entry.agrees?.includes(shaped.name) ? { offOnly: true } : {}),
      ...(value === undefined ? {} : { value }),
    };
  });
  return {
    id,
    section: entry.section,
    title: titleOf(id, entry.place).slice(0, 200),
    fields,
    danger: facts.danger,
  };
}

function leftOut(): WholeLeftOut[] {
  return Object.entries({ ...WHOLE_SETTINGS_TABLE, ...WHOLE_SETTINGS_BESIDE }).flatMap(
    ([id, entry]) =>
      entry.how === "left"
        ? [
            {
              id,
              section: entry.section,
              title: titleOf(id, entry.place).slice(0, 200),
              why: message(wholeWhyMessage(entry.ground))?.() ?? entry.ground,
            },
          ]
        : [],
  );
}

/** The language a phone's own tag words the page in: the catalog's nearest, loaded before any word is asked of it. */
async function spoken(tag: string | undefined): Promise<string> {
  const language = tag ? resolveLanguage([tag], CATALOG_LANGUAGES) : SOURCE_LANGUAGE;
  if (language === SOURCE_LANGUAGE) return language;
  return loadLanguage(language).then(
    () => language,
    () => SOURCE_LANGUAGE,
  );
}

export async function wholeSettings(
  dispatch: CoreDispatch,
  tag: string | undefined,
): Promise<WholeSettings> {
  const reads = new Map<string, Promise<unknown>>();
  const offered = Object.entries(WHOLE_SETTINGS_TABLE).filter(
    (one): one is [string, WholeOffer] => one[1].how === "offer",
  );
  const facts = (
    await Promise.all(offered.map(([id, entry]) => factsOf(dispatch, reads, id, entry)))
  ).filter((one): one is Facts => one !== undefined);
  const language = await spoken(tag);
  return inLanguage(language, () => {
    return {
      // Every section, since one with no row of its own still heads the settings left out of it.
      sections: WHOLE_SETTINGS_SECTIONS.map((id) => ({ id, title: SECTION_TITLES[id]() })),
      settings: facts.map(worded),
      leftOut: leftOut(),
    };
  });
}

/** A value as its field shows it: a choice by its word, a switch as On or Off, none by the field's word for it. */
function shownAs(field: WholeField, value: unknown): string {
  if (value === null || value === undefined) return field.none ?? MESSAGES.forkWholeNone();
  if (typeof value === "boolean")
    return value ? MESSAGES.forkWholeStateOn() : MESSAGES.forkWholeStateOff();
  if (Array.isArray(value)) return value.join(", ");
  return field.options?.find((one) => one.id === String(value))?.word ?? String(value);
}

/**
 * What a change ends, where the computer's own Settings asks before it and
 * no line of the catalog says so: undefined where this value ends nothing,
 * so nothing is asked.
 */
const QUESTIONS: Readonly<Record<string, (value: Json, facts: Facts) => string | undefined>> = {
  "kept-files": (value, { current }) => {
    const length = String(value.length);
    const count = Number((current?.goes as Json | undefined)?.[length] ?? 0);
    return count > 0
      ? MESSAGES.settingsGeneralKeptFilesShorterQuestion({
          count,
          length: wholeChoiceWord("kept-files", "length", length) ?? length,
        })
      : undefined;
  },
  "crew-slots-reset": (value) =>
    value.provider
      ? MESSAGES.settingsSubscriptionsResetSlotsNote()
      : MESSAGES.settingsModelsResetNote(),
  // With no kind chosen both kinds go, which the row's title alone does not say.
  "delete-outside": (value) =>
    value.kind
      ? undefined
      : MESSAGES.settingsOutsideDataDelete({
          what: formatList([
            MESSAGES.settingsOutsideDataGoogleContent(),
            MESSAGES.settingsOutsideDataXContent(),
          ]),
        }),
  // The catalog's line keeps these words for the first mate's own card, in its voice; Settings asks with these.
  "device-remove": (value, { read }) => {
    const device = (Array.isArray(read) ? read : []).find(
      (one: Json) => one?.id === value.deviceId,
    );
    if (!device) return undefined;
    if (!deviceRunsWork(device.kind as DeviceKind))
      return [
        MESSAGES.settingsDevicesRemoveCutOff({ device: String(device.name ?? "") }),
        MESSAGES.settingsDevicesRemoveNewLink(),
      ].join(" ");
    const tasks = Number(device.tasks ?? 0);
    return tasks > 0
      ? MESSAGES.settingsDevicesRemoveTasksStop({ count: tasks })
      : MESSAGES.settingsDevicesRemoveCleansUp();
  },
};

/**
 * The question a change waits on: what the person chose, by each field's
 * name, then what the change ends, as the catalog's line reads it back
 * before the first mate runs it. Undefined where the row asks nothing.
 */
function questionOf(
  facts: Facts,
  row: WholeSetting,
  change: WholeSettingsChange,
  value: Json,
  also: unknown,
): string | undefined {
  const own = QUESTIONS[facts.id]?.(value, facts);
  if (!facts.danger && own === undefined) return undefined;
  let ends = own;
  if (ends === undefined && isAction(facts.id)) {
    const line: ActionLine = ACTIONS[facts.id];
    try {
      ends = facts.id === "purge" ? PURGE_SAYS : line.says?.(value, facts.read ?? null, also);
    } catch {
      ends = undefined;
    }
  }
  const chosen = row.fields
    .filter((field) => Object.hasOwn(change.value, field.name))
    .map((field) => `${field.title}: ${shownAs(field, change.value[field.name])}`);
  return ([...chosen, ...(ends ? [ends] : [])].join("\n") || row.title).slice(0, 2_000);
}

/** How a change went, where its answer says more than that it was sent. */
type Outcome = { refusal?: string; found?: string };

const when = (at: unknown): string =>
  formatDateTime(Number(at), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const notAsked = (answer: Json): Outcome =>
  answer?.asked === false ? { refusal: MESSAGES.forkWholeNotAsked() } : {};

const CHECK_REFUSALS: Readonly<Record<string, Named>> = {
  busy: MESSAGES.settingsSubscriptionsModelCheckBusy,
  "signed-out": MESSAGES.settingsSubscriptionsModelCheckSignedOut,
  "timed-out": MESSAGES.settingsSubscriptionsModelCheckTimedOut,
  failed: MESSAGES.settingsSubscriptionsModelCheckFailed,
  none: MESSAGES.settingsSubscriptionsModelCheckNone,
};

/**
 * Each row whose own answer says it did nothing, or what it found, read as
 * that row's request answers. No one test fits them all: a settings switch
 * answers a plain false when it is off, which is no failure.
 */
const ANSWERS: Readonly<
  Record<string, (answer: Json, account: AccountRow | undefined) => Outcome>
> = {
  "device-update-app": notAsked,
  "device-fix-work": notAsked,
  "device-update-later": (answer) =>
    (answer as unknown) === false ? { refusal: MESSAGES.forkWholeNothingWaiting() } : {},
  "device-restart": (answer) =>
    answer?.refused && Array.isArray(answer.lines) ? { refusal: answer.lines.join(" ") } : {},
  "device-carry-on": (answer) =>
    Array.isArray(answer?.stayed) && answer.stayed.length
      ? { found: answer.stayed.join("\n") }
      : {},
  "kept-files": (answer) =>
    typeof answer?.refused === "string" && answer.refused ? { refusal: answer.refused } : {},
  "kept-job-remove": (answer) => {
    if (answer?.removed !== false) return {};
    const job = answer.job as Json | undefined;
    const failed = job?.removeFailed as Json | undefined;
    if (!failed) return { refusal: MESSAGES.forkWholeRefused() };
    return {
      refusal:
        failed.outcome === "unreachable"
          ? MESSAGES.settingsAutomationKeptOutOfReach({
              computer: String(job?.computerName ?? ""),
              time: when(failed.at),
            })
          : MESSAGES.settingsAutomationKeptRemoveUnfinished({ time: when(failed.at) }),
    };
  },
  "kept-job-check": (answer) => {
    const checked = answer?.checked as Json | undefined;
    const time = when(checked?.at);
    switch (checked?.outcome) {
      case "running":
        return { found: MESSAGES.settingsAutomationKeptRunning({ time }) };
      case "not-running":
        return { found: MESSAGES.settingsAutomationKeptNotRunning({ time }) };
      case "timed-out":
        return { refusal: MESSAGES.settingsAutomationKeptCheckUnfinished({ time }) };
      case "unreachable":
        return {
          refusal: MESSAGES.settingsAutomationKeptOutOfReach({
            computer: String(answer.computerName ?? ""),
            time,
          }),
        };
      default:
        return {};
    }
  },
  "models-check": (answer, account) => {
    const outcome = String(answer?.outcome);
    if (outcome === "checked") return { found: MESSAGES.settingsSubscriptionsModelCheckDone() };
    if (outcome === "missing")
      return {
        refusal: MESSAGES.settingsSubscriptionsModelCheckMissing({
          provider: account?.provider ?? "",
        }),
      };
    return { refusal: (CHECK_REFUSALS[outcome] ?? MESSAGES.forkWholeRefused)() };
  },
  "account-use-reset": (answer, row) => {
    const account = row ? accountWords(row) : "";
    switch (answer?.outcome) {
      case "used":
        return {
          found:
            typeof answer.left === "number"
              ? MESSAGES.accountsSavedResetUsed({ account, count: answer.left })
              : MESSAGES.accountsSavedResetUsedChecking({ account }),
        };
      case "nothing-to-reset":
        return { refusal: MESSAGES.accountsSavedResetNothing({ account }) };
      case "none-left":
        return { refusal: MESSAGES.accountsSavedResetNoneLeft({ account }) };
      default:
        return {};
    }
  },
  "install-client": (answer) =>
    answer?.ready === false
      ? { refusal: MESSAGES.accountsInstallFailed() }
      : { found: MESSAGES.accountsClientReady() },
};

/**
 * A refusal the computer's Settings words itself from the row's reading, where the request's own answer is a
 * sentence written for a first mate's tool call: the account and model the saved rules would keep apart.
 */
const REFUSALS: Readonly<
  Record<string, (value: WholeSettingsChange["value"], read: Json) => string | undefined>
> = {
  "model-account-rules": (value, read) => {
    const kept = (read as AccountModelRulesView).seatKept;
    return value.enabled === true && kept
      ? MESSAGES.settingsAccountModelRulesSeatKept(kept)
      : undefined;
  },
};

/** The rows whose own answer or refusal is read above, for the table's test to hold each to an offered row. */
export const WHOLE_ANSWER_ROWS: readonly string[] = [
  ...Object.keys(ANSWERS),
  ...Object.keys(REFUSALS),
];

/** A handler's answer that says it did nothing, in its own words. */
function refusalIn(answer: unknown): string | undefined {
  const said = answer as {
    ok?: unknown;
    refused?: unknown;
    text?: unknown;
    refusal?: unknown;
  } | null;
  if (said === null || typeof said !== "object" || said.ok !== false) return undefined;
  for (const told of [said.text, said.refusal, said.refused])
    if (typeof told === "string" && told) return told;
  return MESSAGES.forkWholeRefused();
}

/** A pick whose choices are numbers sends its choice as that number, as the setting's own control does. */
function typed(id: string, flat: Record<string, unknown>): Record<string, unknown> {
  const fields = wholeFieldsOf(id) ?? [];
  return Object.fromEntries(
    Object.entries(flat).map(([name, value]) => {
      const numeric = fields
        .find((field) => field.name === name)
        ?.options?.find((one) => typeof one === "number" && String(one) === value);
      return [name, numeric ?? value];
    }),
  );
}

/** A refusal of a value names its field as the page does, never by its place in the value. */
function inFieldNames(refusal: string, row: WholeSetting): string {
  let said = refusal;
  for (const field of [...row.fields].sort((a, b) => b.name.length - a.name.length))
    said = said.replaceAll(`value.${field.name}`, field.title);
  return said.slice(0, 2_000);
}

/**
 * A change's fields as its request takes them: a choice kept on another
 * computer goes by its own name there, to that computer unless the change
 * names one itself.
 */
function sentAs(facts: Facts, chosen: WholeSettingsChange["value"]): Record<string, unknown> {
  const targets = Object.entries(facts.entry.targets ?? {});
  const computer = targets.find(([, target]) => target === "device")?.[0];
  const sent: Record<string, unknown> = { ...chosen };
  for (const [name, target] of targets) {
    const picked = targetOptions(target, facts.lists[name] ?? []).find(
      (one) => one.id === chosen[name],
    );
    if (picked?.key === undefined) continue;
    sent[name] = picked.key;
    if (computer) sent[computer] ??= picked.deviceId;
  }
  for (const [name, drawn] of Object.entries(facts.entry.carried ?? {}))
    if (Object.hasOwn(chosen, drawn)) sent[name] = carriedValue(facts.entry, facts.current, name);
  return sent;
}

/** What the terminal command and a connected program are answered: a row's change is a paired device's page's own. */
// i18n-exempt: answered to the terminal command or a connected program, never shown in the app
export const WHOLE_NOT_A_COMMANDS =
  "inf:whole-settings:change is answered only to a paired device's own page. Send the setting's own request.";

export async function changeWholeSetting(
  dispatch: CoreDispatch,
  change: WholeSettingsChange,
): Promise<WholeSettingsChanged> {
  // A row sends its setting's request as the person. Through one, the terminal command or a connected program
  // would reach what its own door refuses or asks about first, such as the switch that lets the crew run the command.
  if (askedFromTheCommand()) throw new Error(WHOLE_NOT_A_COMMANDS);
  const entry = Object.hasOwn(WHOLE_SETTINGS_TABLE, change.id)
    ? WHOLE_SETTINGS_TABLE[change.id]
    : undefined;
  if (entry?.how !== "offer") return { ok: false, refusal: MESSAGES.forkWholeNotOffered() };
  for (const name of entry.agrees ?? [])
    if (change.value[name] === true) return { ok: false, refusal: MESSAGES.forkWholeAgrees() };
  const language = await spoken(change.language);
  const before = await factsOf(dispatch, new Map(), change.id, entry);
  if (!before) return { ok: false, refusal: MESSAGES.forkWholeNotOffered() };
  // A field of the value the row does not draw is never the page's to send: one sent as it stands, one carried
  // as the computer holds it, or the field carried ones go with while the computer holds none.
  const drawn = new Set(before.fields.map((field) => field.name));
  for (const field of wholeFieldsOf(change.id) ?? [])
    if (!drawn.has(field.name) && Object.hasOwn(change.value, field.name))
      return { ok: false, refusal: MESSAGES.forkWholeNotOffered() };
  const row = inLanguage(language, () => worded(before));
  let outcome: Outcome = {};
  try {
    const value = valueFromFields(schemaOf(change.id), {
      ...typed(change.id, sentAs(before, change.value)),
      ...entry.fixed,
    }) as Json;
    const line: ActionLine | undefined = isAction(change.id) ? ACTIONS[change.id] : undefined;
    if (line && (!line.change || !wholeReaches(line.change)))
      return { ok: false, refusal: MESSAGES.forkWholeNotOffered() };
    if (!change.sure) {
      const also = line?.offerReads
        ? await (dispatch(line.offerReads, []) as Promise<unknown>).catch(() => null)
        : undefined;
      const asks = inLanguage(language, () => questionOf(before, row, change, value, also));
      if (asks !== undefined) return { ok: false, asks };
    }
    let answer: unknown;
    if (line && isAction(change.id)) {
      const args = await actionRequest(dispatch, change.id, value);
      const refused = line.refuses?.(args);
      if (refused) return { ok: false, refusal: refused };
      answer = await dispatch(line.change as CoreInvokeChannel, args);
    } else {
      const act = adminAct(change.id) as AdminAct;
      answer = await act.run(act.value.parse(value), actContext(dispatch));
    }
    const said = refusalIn(answer);
    if (said) return { ok: false, refusal: said };
    const account = accountRows(before.lists.accountId ?? []).find(
      (one) => one.choice.id === change.value.accountId,
    );
    outcome = inLanguage(
      language,
      () => ANSWERS[change.id]?.((answer ?? {}) as Json, account) ?? {},
    );
  } catch (error) {
    const own = inLanguage(language, () =>
      REFUSALS[change.id]?.(change.value, (before.read ?? {}) as Json),
    );
    return {
      ok: false,
      refusal:
        own?.slice(0, 2_000) ??
        inFieldNames(error instanceof Error ? error.message : String(error), row),
    };
  }
  if (outcome.refusal) return { ok: false, refusal: outcome.refusal.slice(0, 2_000) };
  const facts = await factsOf(dispatch, new Map(), change.id, entry);
  return {
    ok: true,
    setting: facts ? inLanguage(language, () => worded(facts)) : null,
    ...(outcome.found ? { found: outcome.found.slice(0, 2_000) } : {}),
  };
}

/** The dispatcher's two entries; `outer` is the whole dispatcher, read once it exists. */
export function wholeSettingsHandlers(outer: () => CoreDispatch) {
  return {
    "inf:whole-settings:get": ({ language }: { language?: string | undefined }) =>
      wholeSettings(outer(), language),
    "inf:whole-settings:change": (change: WholeSettingsChange) =>
      changeWholeSetting(outer(), change),
  };
}
