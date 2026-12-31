import { ACTION_NAMES, ACTIONS, type ActionLine, type ActionName } from "@shared/actions";
import { BUILT_IN_THEME_IDS, BUILT_IN_THEMES } from "@shared/colorThemes";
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
  WHOLE_SETTINGS_TABLE,
  type WholeEntry,
  type WholeGround,
  type WholeLabel,
  type WholeOffer,
  type WholeTarget,
} from "@shared/fork_wholeSettingsTable";
import { inLanguage } from "@shared/i18n/current";
import {
  isPseudoLanguage,
  ownLanguageName,
  resolveLanguage,
  SOURCE_LANGUAGE,
} from "@shared/i18n/languages";
import { loadLanguage } from "@shared/i18n/load";
import { CATALOG_LANGUAGES, MESSAGES } from "@shared/i18n/messages.generated";
import { type CoreInvokeChannel, invokeContract } from "@shared/ipc";
import { SETTINGS_PLACES } from "@shared/settingsPlaces";
import { needsReadback } from "@shared/wordsAuthority";
import { z } from "zod";
import {
  ADMIN_ACT_NAMES,
  type AdminAct,
  type AdminActContext,
  adminAct,
} from "../connector/fork_adminActs";
import type { CoreDispatch } from "../dispatcher";
import { actionRequest, actionValue } from "../pi/appTools";
import { hiddenRequest } from "../toolActivity/credentialRequests";

/**
 * Fork: every setting as rows a paired phone draws, and one row's change
 * (docs/helper/fork_whole-settings.md). The rows come from the action
 * catalog and the acts outside it, by `WHOLE_SETTINGS_TABLE`; a change sends
 * the request the setting's own control in Settings sends, as the captain,
 * so its handler's checks, its Activity line and its refusals are the ones a
 * press in Settings meets. Only a setting the table offers runs.
 */

type Json = Record<string, unknown>;
type Option = { id: string; word: string };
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

/** A choice as the computer names it, read as words: `model-names` is "Model names". */
function choiceWord(value: string | number): string {
  const words = String(value).replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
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

/** The list each kind of choice is read from; a language's is the catalog's own, read from nowhere. */
const TARGET_READS: Record<WholeTarget, CoreInvokeChannel | null> = {
  account: "inf:accounts:list",
  device: "inf:devices:list",
  repo: "inf:repos:list",
  project: "inf:projects:list",
  model: "inf:models:slots",
  provider: "inf:auth:providers",
  integration: "inf:integrations:list",
  automation: "inf:automation:list",
  "kept-job": "inf:automation:kept",
  runbook: "inf:settings:runbooks:get",
  "private-site": "inf:browser:private-sites",
  connector: "inf:integrations:list",
  language: null,
  theme: "inf:settings:appearance:get",
};

function named(list: unknown, id = "id", ...words: string[]): Option[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((one: Json) => {
    const key = one?.[id];
    if (typeof key !== "string" || !key) return [];
    const word = words.map((name) => one[name]).find((text) => typeof text === "string" && text);
    return [{ id: key, word: typeof word === "string" ? word : key }];
  });
}

/** The choices one of the computer's lists gives a field: each thing's id and the name Settings shows it under. */
function targetOptions(target: WholeTarget, read: unknown): Option[] {
  const view = (read ?? {}) as Json;
  switch (target) {
    case "account":
      return named(read, "id", "label", "identity", "provider");
    case "device":
    case "repo":
    case "project":
    case "runbook":
      return named(read, "id", "name", "title");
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

/** A value a line can say plainly: words, a number, a switch, none, or a short list of those. */
function plain(value: unknown): string | undefined {
  if (value === null) return "none";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (
    Array.isArray(value) &&
    value.every((one) => typeof one === "string" || typeof one === "number")
  )
    return value.length ? value.join(", ") : "none";
  return undefined;
}

/**
 * What the computer keeps now, a line a field, cut to what a phone's page
 * holds. A field that holds a list of things, such as every account, has no
 * line: the row's own choices name them.
 */
function nowLines(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  // An empty list with no field's name beside it would read "none" under a row such as Install a tool.
  if (Array.isArray(value) && !value.length) return [];
  if (typeof value !== "object" || Array.isArray(value)) {
    const said = plain(value);
    return said === undefined ? [] : [said.slice(0, 400)];
  }
  return Object.entries(value as Json)
    .flatMap(([name, one]) => {
      const said = plain(one);
      return said === undefined ? [] : [`${name}: ${said}`.slice(0, 400)];
    })
    .slice(0, 24);
}

/** What one setting's row is built from, read before any of it is worded. */
type Facts = {
  id: string;
  entry: WholeOffer;
  fields: ShapedField[];
  current: Json | undefined;
  /** What each listed field's choices are read from, worded once the page's language is known. */
  lists: Record<string, unknown>;
  danger: boolean;
};

async function reading(
  dispatch: CoreDispatch,
  reads: Map<string, Promise<unknown>>,
  channel: CoreInvokeChannel,
): Promise<unknown> {
  let read = reads.get(channel);
  if (!read) {
    // A list the computer cannot answer here leaves its field to be typed, and its setting on the page.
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

/** Whether a row may send this request: one a paired device may ask itself, a read, or one of the two above. */
export function wholeReaches(channel: string): boolean {
  if (!Object.hasOwn(invokeContract, channel)) return false;
  const { reach, effect } = invokeContract[channel as CoreInvokeChannel];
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
    hostAct: () => Promise.reject(new Error("A window's own setting is changed on its computer.")),
    style: () => "",
  };
}

async function factsOf(
  dispatch: CoreDispatch,
  reads: Map<string, Promise<unknown>>,
  id: string,
  entry: WholeOffer,
): Promise<Facts | undefined> {
  const shaped = wholeFieldsOf(id);
  if (!shaped) return undefined;
  const fields = shaped.filter((field) => !Object.hasOwn(entry.fixed ?? {}, field.name));
  let current: Json | undefined;
  let danger = entry.danger === true;
  if (isAction(id)) {
    const line: ActionLine = ACTIONS[id];
    if (line.current) {
      const read = await reading(dispatch, reads, line.current as CoreInvokeChannel);
      try {
        current = read === undefined ? undefined : actionValue(id, read);
      } catch {
        current = undefined;
      }
    }
    danger ||= needsReadback(id);
  } else {
    const act = adminAct(id) as AdminAct;
    current = act.current
      ? ((await act.current(actContext(dispatch)).catch(() => undefined)) as Json | undefined)
      : undefined;
    danger ||= act.consent;
  }
  const lists: Record<string, unknown> = {};
  for (const [field, target] of Object.entries(entry.targets ?? {})) {
    const from = TARGET_READS[target];
    lists[field] = from ? await reading(dispatch, reads, from) : undefined;
  }
  return { id, entry, fields, current, lists, danger };
}

function labelOf(entry: WholeOffer, name: string): string {
  const leaf = name.split(".").at(-1) ?? name;
  const label = entry.labels?.[name] ?? WHOLE_DEFAULT_LABELS[leaf];
  return (label && message(wholeLabelMessage(label))?.()) ?? choiceWord(leaf);
}

function worded(facts: Facts): WholeSetting {
  const { id, entry } = facts;
  const fields: WholeField[] = facts.fields.map((shaped) => {
    const at = entry.from?.[shaped.name] ?? shaped.name;
    const kept = facts.current === undefined ? undefined : valueAt(facts.current, at);
    const target = entry.targets?.[shaped.name];
    const listed = target ? targetOptions(target, facts.lists[shaped.name]) : undefined;
    const options = listed?.length
      ? listed
      : shaped.options?.map((one) => ({ id: String(one), word: choiceWord(one) }));
    const kind = listed?.length ? "pick" : shaped.kind;
    const fits =
      kind === "switch"
        ? typeof kept === "boolean"
        : kind === "number"
          ? typeof kept === "number"
          : kind === "lines"
            ? Array.isArray(kept) && kept.every((one) => typeof one === "string")
            : kind === "pick"
              ? (typeof kept === "string" || typeof kept === "number") &&
                options?.some((one) => one.id === String(kept)) === true
              : typeof kept === "string";
    return {
      name: shaped.name,
      title: labelOf(entry, shaped.name),
      kind,
      required: shaped.required,
      ...(shaped.nullable ? { none: MESSAGES.forkWholeNone() } : {}),
      ...(options && kind === "pick" ? { options: options.slice(0, 400) } : {}),
      ...(shaped.min === undefined ? {} : { min: shaped.min }),
      ...(shaped.max === undefined ? {} : { max: shaped.max }),
      ...(shaped.whole === undefined ? {} : { whole: shaped.whole }),
      ...(entry.agrees?.includes(shaped.name) ? { offOnly: true } : {}),
      value: fits ? (kind === "pick" ? String(kept) : (kept as WholeField["value"])) : null,
    };
  });
  return {
    id,
    section: entry.section,
    title: titleOf(id, entry.place).slice(0, 200),
    now: nowLines(facts.current),
    fields,
    danger: facts.danger,
  };
}

function leftOut(): WholeLeftOut[] {
  return Object.entries(WHOLE_SETTINGS_TABLE).flatMap(([id, entry]) =>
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

/** A handler's answer that says it did nothing, in its own words. */
function refusalIn(answer: unknown): string | undefined {
  const said = answer as {
    ok?: unknown;
    refused?: unknown;
    text?: unknown;
    refusal?: unknown;
  } | null;
  if (said === null || typeof said !== "object" || said.ok !== false) return undefined;
  for (const words of [said.text, said.refusal, said.refused])
    if (typeof words === "string" && words) return words;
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

export async function changeWholeSetting(
  dispatch: CoreDispatch,
  change: WholeSettingsChange,
): Promise<WholeSettingsChanged> {
  const entry = Object.hasOwn(WHOLE_SETTINGS_TABLE, change.id)
    ? WHOLE_SETTINGS_TABLE[change.id]
    : undefined;
  if (entry?.how !== "offer") return { ok: false, refusal: MESSAGES.forkWholeNotOffered() };
  for (const name of Object.keys(change.value))
    if (Object.hasOwn(entry.fixed ?? {}, name))
      return { ok: false, refusal: MESSAGES.forkWholeNotOffered() };
  for (const name of entry.agrees ?? [])
    if (change.value[name] === true) return { ok: false, refusal: MESSAGES.forkWholeAgrees() };
  try {
    const value = valueFromFields(schemaOf(change.id), {
      ...typed(change.id, change.value),
      ...entry.fixed,
    });
    if (isAction(change.id)) {
      const line: ActionLine = ACTIONS[change.id];
      if (!line.change || !wholeReaches(line.change))
        return { ok: false, refusal: MESSAGES.forkWholeNotOffered() };
      const args = await actionRequest(dispatch, change.id, value);
      const refused = line.refuses?.(args);
      if (refused) return { ok: false, refusal: refused };
      const answer = await dispatch(line.change as CoreInvokeChannel, args);
      const said = refusalIn(answer);
      if (said) return { ok: false, refusal: said };
    } else {
      const act = adminAct(change.id) as AdminAct;
      await act.run(act.value.parse(value), actContext(dispatch));
    }
  } catch (error) {
    return {
      ok: false,
      refusal: (error instanceof Error ? error.message : String(error)).slice(0, 2_000),
    };
  }
  const facts = await factsOf(dispatch, new Map(), change.id, entry);
  const language = await spoken(change.language);
  return { ok: true, setting: facts ? inLanguage(language, () => worded(facts)) : null };
}

// i18n-exempt: a test's failure lines for whoever changed the table, never shown in the app
const PROBLEM = {
  unnamed: (id: string) =>
    `${id}: a setting WHOLE_SETTINGS_TABLE does not name; offer it on the phone or leave it out with its ground`,
  unknown: (id: string) =>
    `${id}: the table names a setting that is neither a catalog line nor an act`,
  place: (id: string, place: string) => `${id}: no Settings row is named ${place}`,
  title: (id: string, name: string) => `${id}: no message ${name} names it`,
  why: (id: string, name: string) => `${id}: no message ${name} says why`,
  secrets: (id: string) => `${id}: Secrets is never served to a phone`,
  editor: (id: string) => `${id}: its value takes an editor of its own; leave it out as editor`,
  noRequest: (id: string) => `${id}: the line sends no request of its own`,
  windows: (id: string, change: string) =>
    `${id}: ${change} is a window's own request, never the core's`,
  home: (id: string, change: string) => `${id}: ${change} stays with the first mate's computer`,
  carries: (id: string, change: string) =>
    `${id}: ${change} can carry a key, or answers a link that lets its holder in`,
  lacks: (id: string, what: string, key: string) =>
    `${id}: ${what} names ${key}, which its value lacks`,
  agrees: (id: string, key: string) =>
    `${id}: agrees names ${key}, which is no switch of its value`,
  unlabeled: (id: string, field: string) => `${id}: its field ${field} has no label`,
  label: (id: string, name: string, field: string) => `${id}: no message ${name} labels ${field}`,
};

/**
 * Each way the table is out of step with the settings it names; empty when
 * every setting is offered or left out once, each offered one can be drawn
 * and sent, and each word it shows is in the catalog.
 */
export function wholeTableProblems(
  names: readonly string[] = [...ACTION_NAMES, ...ADMIN_ACT_NAMES],
  table: Readonly<Record<string, WholeEntry>> = WHOLE_SETTINGS_TABLE,
): string[] {
  const problems: string[] = [];
  for (const name of names) if (!Object.hasOwn(table, name)) problems.push(PROBLEM.unnamed(name));
  for (const [id, entry] of Object.entries(table)) {
    if (!names.includes(id)) {
      problems.push(PROBLEM.unknown(id));
      continue;
    }
    if (entry.place && !SETTINGS_PLACES.some((one) => one.item === entry.place))
      problems.push(PROBLEM.place(id, entry.place));
    if (!entry.place && !adminAct(id) && !message(wholeTitleMessage(id)))
      problems.push(PROBLEM.title(id, wholeTitleMessage(id)));
    if (entry.how === "left") {
      if (!message(wholeWhyMessage(entry.ground)))
        problems.push(PROBLEM.why(id, wholeWhyMessage(entry.ground)));
      continue;
    }
    if (entry.section === "secrets") problems.push(PROBLEM.secrets(id));
    const shaped = wholeFieldsOf(id);
    if (!shaped) {
      problems.push(PROBLEM.editor(id));
      continue;
    }
    if (isAction(id)) {
      const change = (ACTIONS[id] as ActionLine).change;
      if (!change) problems.push(PROBLEM.noRequest(id));
      else if (!Object.hasOwn(invokeContract, change)) problems.push(PROBLEM.windows(id, change));
      else if (
        invokeContract[change as CoreInvokeChannel].reach !== "views" &&
        !WHOLE_HOME_CHANNELS.includes(change)
      )
        problems.push(PROBLEM.home(id, change));
      else if (hiddenRequest(change, [""])) problems.push(PROBLEM.carries(id, change));
    }
    const known = new Set(shaped.map((field) => field.name));
    for (const [what, keys] of [
      ["labels", entry.labels],
      ["targets", entry.targets],
      ["fixed", entry.fixed],
      ["from", entry.from],
    ] as const)
      for (const key of Object.keys(keys ?? {}))
        if (!known.has(key)) problems.push(PROBLEM.lacks(id, what, key));
    for (const key of entry.agrees ?? [])
      if (shaped.find((field) => field.name === key)?.kind !== "switch")
        problems.push(PROBLEM.agrees(id, key));
    for (const field of shaped) {
      if (Object.hasOwn(entry.fixed ?? {}, field.name)) continue;
      const leaf = field.name.split(".").at(-1) ?? field.name;
      const label = entry.labels?.[field.name] ?? WHOLE_DEFAULT_LABELS[leaf];
      if (!label) problems.push(PROBLEM.unlabeled(id, field.name));
      else if (!message(wholeLabelMessage(label)))
        problems.push(PROBLEM.label(id, wholeLabelMessage(label), field.name));
    }
  }
  return problems;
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
