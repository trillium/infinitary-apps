import { currentLanguage, inLanguage } from "@shared/i18n/current";
import { SOURCE_LANGUAGE } from "@shared/i18n/languages";
import * as m from "@shared/i18n/messages.generated";
import {
  allCommandIds,
  type Bindings,
  COMMAND_IDS,
  type CommandId,
  type CommandSections,
  isBrowserCommand,
  isCatalogCommand,
  isWindowCommand,
  KEYBOARD_COMMANDS,
  type KeyboardCommand,
  keyHint,
  type PanelCommand,
  type PanelCommandId,
  panelCommandEntry,
  type WindowCommandId,
} from "@shared/keyboard";
import type { KeySystem } from "@shared/platform";
import { letterSequenceTier, matchTier, queryWords } from "./commandMatch";

/**
 * Command search's list (docs/keyboard.md): the window's commands by name,
 * in the catalog's order, each with its key and, when it cannot run now,
 * why. Search itself is not on its own list.
 */
export const SEARCHED_COMMANDS: readonly WindowCommandId[] = COMMAND_IDS.filter(
  (id): id is WindowCommandId => isWindowCommand(id) && id !== "commands.search",
);

export type CommandRow = {
  id: WindowCommandId | PanelCommandId;
  label: string;
  /**
   * A panel's command: the title of the panel it is listed under
   * (docs/keyboard.md); none for the window's own, the app's own panels'
   * among them.
   */
  panel?: string;
  /** Its first key as a hint shows it, or none for a command chosen only by name. */
  keys: string | undefined;
  refusal: string | null;
};

/** A Settings section this window offers, in the tab column's order. */
export type SettingsSearchSection = {
  id: string;
  label: string;
  /** The tab's English label, so a person who knows that name still finds it. */
  englishLabel: string;
};

/** A section row: the tab's words, and no key. Choosing it only opens that section. */
export type SettingsSectionRow = {
  sectionId: string;
  label: string;
  refusal: null;
};

export type SearchListRow = CommandRow | SettingsSectionRow;

/**
 * Sections whose only command opens that section. A row for the section is
 * left out while that command is already listed, so the list does not say
 * the same open twice.
 */
const SECTION_ONLY_OPEN: Record<string, WindowCommandId> = {
  keyboard: "settings.keyboard",
  panels: "settings.panels",
  runbooks: "settings.runbooks",
  usage: "settings.usage",
  automation: "settings.automation",
  integrations: "settings.integrations",
  secrets: "settings.secrets",
};

/** Intelligence's id stays subscriptions, and that word finds the section. */
const SECTION_ID_WORD: Record<string, string> = {
  subscriptions: "subscriptions",
};

/**
 * Whether a command's words hold every word typed, in any order and case:
 * its label's and the other words it is found by (`searchWords`).
 */
export function commandMatches(
  label: string,
  query: string,
  searchWords: readonly string[] = [],
): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [label, ...searchWords].join(" ").toLowerCase();
  return words.every((word) => text.includes(word));
}

/**
 * The words a catalog command is found by beyond its label: its own search
 * words, and in another language its English label and search words too, so
 * a person who knows a command's English name still finds it (docs/keyboard.md).
 */
function catalogSearchWords(command: KeyboardCommand): readonly string[] {
  const own = command.searchWords ?? [];
  if (currentLanguage() === SOURCE_LANGUAGE) return own;
  const english = inLanguage(SOURCE_LANGUAGE, () => [
    command.label,
    ...(command.searchWords ?? []),
  ]);
  return [...own, ...english];
}

/**
 * Whether this build offers a command where it acts: one whose Settings
 * section this build does not show - Devices, behind the multi-machine
 * gate, or Secrets without protected storage - is never listed
 * (docs/keyboard.md, "A command").
 */
export function commandOffered(id: CommandId, sections: CommandSections): boolean {
  if (sections.browserDisabled && isBrowserCommand(id)) return false;
  const { section } = KEYBOARD_COMMANDS[id] as KeyboardCommand;
  return section === undefined || sections[section] === true;
}

type CommandCandidate = {
  row: CommandRow;
  words: readonly string[];
};

/**
 * Every offered command, unfiltered, in catalog order. The window's commands
 * come first, with the app's own panels among them. Each other panel's
 * follows under its title.
 */
function commandCandidates(
  refusal: (id: WindowCommandId | PanelCommandId) => string | null,
  bindings: Bindings,
  sections: CommandSections,
  panels: readonly PanelCommand[],
  system: KeySystem,
  labels: Partial<Record<WindowCommandId, string>>,
): CommandCandidate[] {
  const searched = new Set<string>(SEARCHED_COMMANDS);
  return allCommandIds(panels).flatMap((id): CommandCandidate[] => {
    if (isCatalogCommand(id)) {
      const command: KeyboardCommand = KEYBOARD_COMMANDS[id];
      if (!searched.has(id) || !commandOffered(id, sections)) return [];
      const windowId = id as WindowCommandId;
      const label = labels[windowId] ?? command.label;
      return [
        {
          row: {
            id: windowId,
            label,
            keys: keyHint(id, bindings, system),
            refusal: refusal(windowId),
          },
          words: catalogSearchWords(command),
        },
      ];
    }
    const command = panels.find((candidate) => candidate.id === id);
    if (!command) return [];
    const entry = panelCommandEntry(command, system);
    return [
      {
        row: {
          id: command.id,
          label: entry.label,
          ...(command.own ? {} : { panel: command.panel }),
          keys: keyHint(command.id, bindings, system),
          refusal: refusal(command.id),
        },
        words: command.own
          ? catalogSearchWords(entry)
          : [command.panel, ...(entry.searchWords ?? [])],
      },
    ];
  });
}

function sectionRowLabel(name: string): string {
  return m.shellCommandSearchSectionRow({ section: name });
}

function sectionWords(section: SettingsSearchSection): string[] {
  const words = [
    section.englishLabel,
    inLanguage(SOURCE_LANGUAGE, () => sectionRowLabel(section.englishLabel)),
  ];
  const idWord = SECTION_ID_WORD[section.id];
  if (idWord) words.push(idWord);
  return words;
}

/** The tier of rows that matched only by letters typed in order (MatchTier 4). */
const LETTERS_TIER = 4;

/**
 * Commands and offered Settings sections, ranked together once words are
 * typed. An empty query is today's command list, with no section row.
 * Inside a tier, commands keep today's order, then sections in tab order,
 * except the letters-in-order tier, where sections come first: a growing
 * catalog of command labels will sooner or later hold the letters of a
 * section name, and typing those letters must still open the section.
 */
export function searchRows(
  query: string,
  refusal: (id: WindowCommandId | PanelCommandId) => string | null,
  bindings: Bindings,
  sections: CommandSections = {},
  panels: readonly PanelCommand[] = [],
  system: KeySystem = "mac",
  labels: Partial<Record<WindowCommandId, string>> = {},
  settings: readonly SettingsSearchSection[] = [],
): SearchListRow[] {
  const candidates = commandCandidates(refusal, bindings, sections, panels, system, labels);
  if (queryWords(query).length === 0) return candidates.map((candidate) => candidate.row);
  const ranked: { tier: 1 | 2 | 3 | 4; kind: 0 | 1; index: number; row: SearchListRow }[] = [];
  candidates.forEach((candidate, index) => {
    const tier = matchTier(query, candidate.row.label, candidate.words);
    if (tier === null) return;
    ranked.push({ tier, kind: 0, index, row: candidate.row });
  });
  const listed = new Set(ranked.flatMap((item) => ("id" in item.row ? [item.row.id] : [])));
  settings.forEach((section, index) => {
    const onlyOpen = SECTION_ONLY_OPEN[section.id];
    if (onlyOpen !== undefined && listed.has(onlyOpen)) return;
    const label = sectionRowLabel(section.label);
    const words = sectionWords(section);
    const tier = matchTier(query, label, words) ?? letterSequenceTier(query, label, words);
    if (tier === null) return;
    ranked.push({
      tier,
      kind: 1,
      index,
      row: { sectionId: section.id, label, refusal: null },
    });
  });
  ranked.sort(
    (left, right) =>
      left.tier - right.tier ||
      (left.tier === LETTERS_TIER ? right.kind - left.kind : left.kind - right.kind) ||
      left.index - right.index,
  );
  return ranked.map((item) => item.row);
}

/** The row an arrow moves to, wrapping at either end; -1 when there are none. */
export function stepSelection(count: number, selected: number, step: 1 | -1): number {
  if (count === 0) return -1;
  if (selected < 0) return step === 1 ? 0 : count - 1;
  return (selected + step + count) % count;
}

/** A removed selection must not let Enter activate the row that took its place. */
export function selectedSearchIndex(ids: readonly string[], selected: string | null): number {
  return selected === null ? (ids.length === 0 ? -1 : 0) : ids.indexOf(selected);
}
