import type { SpokenFormsEntry } from "@shared/cursorlessWords";
import { HAT_ACTION_KEYS, HAT_ACTIONS } from "@shared/hats";
import type {
  PanelCheatsheetData as CheatsheetData,
  PanelCheatsheetItem as CheatsheetItem,
  PanelCheatsheetSection as CheatsheetSection,
} from "@shared/personal/contracts";
import {
  getCheatsheetInfo,
  getDefaultSpokenFormEntries,
} from "../cursorless/lib-common/cheatsheet/getCheatsheetInfo";
import { hatColorReferences, hatShapeReferences } from "../cursorless/lib-common/references";
import type { SpokenFormEntry } from "../cursorless/lib-common/types/TalonSpokenForms";
import {
  ACTION_SUPPORT,
  REFUSED_COMPOUND_TARGETS,
  WORKING_MARKS,
  WORKING_MODIFIERS,
  WORKING_PAIRS,
  WORKING_SCOPES,
} from "./cursorlessSupport";

/**
 * The cheatsheet's data (docs/hats.md, "The cheatsheet"): Cursorless's own
 * sections for its default spoken forms, kept to what the window answers.
 * The fork's cheatsheet page (`scripts/fork_cursorless-cheatsheet/`) and the
 * `cursorless.cheatsheet` read are both built from it.
 */

/** The sections whose rows the window keeps by their reference id; `all` keeps every row. */
const KEPT_SECTIONS: Readonly<Record<string, readonly string[] | "all">> = {
  destinations: "all",
  scopes: WORKING_SCOPES,
  modifiers: WORKING_MODIFIERS,
  pairedDelimiters: WORKING_PAIRS,
  specialMarks: WORKING_MARKS,
};

/**
 * Every color and shape with its spoken form, whether or not Cursorless turns
 * it on by default: the card keeps the ones on in Settings. A form in the
 * person's own file wins over Cursorless's.
 */
function hatStyleItems(
  references: Readonly<Record<string, { name: string; defaultSpokenForm: string }>>,
  own: (id: string) => string | undefined,
): CheatsheetItem[] {
  return Object.entries(references).map(([id, { name, defaultSpokenForm }]) => ({
    id,
    variations: [{ spokenForm: own(id) ?? defaultSpokenForm, description: name }],
  }));
}

/**
 * Cursorless's own entries with the person's laid over them, one per type and
 * id. The person's file wins whole for an entry it has, so a renamed word
 * shows as they say it, and an id it spells with no words drops off the page
 * as it does in Cursorless's own cheatsheet.
 */
function entriesOver(own: readonly SpokenFormsEntry[]): SpokenFormEntry[] {
  const key = (entry: { type: string; id: string }) => `${entry.type}\0${entry.id}`;
  const merged = new Map<string, SpokenFormEntry>(
    getDefaultSpokenFormEntries().map((entry) => [key(entry), entry]),
  );
  // The file is Talon's own and its types are Cursorless's; the vendored type is the closed set they name.
  for (const entry of own) merged.set(key(entry), entry as SpokenFormEntry);
  return [...merged.values()];
}

type Rows = Readonly<Record<string, { where: string; means?: string } | undefined>>;

/** The page's data: Cursorless's own words, or the person's laid over them when their Talon file is given. */
export function buildCheatsheetData(own?: readonly SpokenFormsEntry[]): CheatsheetData {
  const entries = entriesOver(own ?? []);
  const info = getCheatsheetInfo(entries);
  const ownForm = (type: string) => (id: string) =>
    own?.find((entry) => entry.type === type && entry.id === id)?.spokenForms[0];
  const section = (id: string): CheatsheetSection => {
    const found = info.sections.find((candidate) => candidate.id === id);
    if (!found) throw new Error(`Cursorless's cheatsheet has no section ${id}`);
    return found;
  };
  const rows = ACTION_SUPPORT as Rows;

  // The window's own meaning wins over Cursorless's where the row gives one.
  const meant = (item: CheatsheetItem): CheatsheetItem => {
    const means = rows[item.id]?.means;
    return means
      ? { ...item, variations: item.variations.map((v) => ({ ...v, description: means })) }
      : item;
  };
  const actions = section("actions").items;
  const worksAt = (where: "any" | "box") =>
    actions
      .filter(
        (item) =>
          rows[item.id]?.where === where || (where === "any" && rows[item.id]?.where === "card"),
      )
      .map(meant);

  // A kept id Cursorless no longer has fails the stock build (cheatsheetBuild.test.ts builds it), so the list cannot silently shrink.
  // A person's own file may turn a form off, which drops that row from the page, so only the stock build asks.
  for (const [id, kept] of Object.entries(KEPT_SECTIONS)) {
    if (kept === "all" || own !== undefined) continue;
    const have = new Set(section(id).items.map((item) => item.id));
    const missing = kept.filter((name) => !have.has(name));
    if (missing.length > 0) throw new Error(`${id}: Cursorless has no ${missing.join(", ")}`);
  }
  const kept = (id: string): CheatsheetSection => {
    const { name, items } = section(id);
    const ids = KEPT_SECTIONS[id];
    return {
      id,
      name,
      items: ids === "all" || !ids ? items : items.filter((i) => ids.includes(i.id)),
    };
  };

  const compound = section("compoundTargets");
  const sections: CheatsheetSection[] = [
    // i18n-exempt: Cursorless's own section name, written into the cheatsheet page
    { id: "actions", name: "Actions", items: worksAt("any") },
    kept("destinations"),
    kept("scopes"),
    kept("modifiers"),
    kept("pairedDelimiters"),
    kept("specialMarks"),
    {
      ...compound,
      items: compound.items.filter(
        (item) => !(REFUSED_COMPOUND_TARGETS as readonly string[]).includes(item.id),
      ),
    },
  ];

  // Every action of the support table, the refused ones too, so a note can name one in the person's words.
  const actionWords = Object.fromEntries(
    Object.keys(ACTION_SUPPORT).flatMap((id) => {
      const word = entries.find((entry) => entry.type === "action" && entry.id === id)
        ?.spokenForms[0];
      return word ? [[id, word]] : [];
    }),
  );

  // The counts are of Cursorless's listed actions, the ones a person can say.
  const sayable = (where: string) =>
    actions.filter(
      (item) =>
        rows[item.id]?.where === where || (where === "any" && rows[item.id]?.where === "card"),
    ).length;
  return {
    sections,
    boxActions: worksAt("box"),
    working: { any: sayable("any"), box: sayable("box"), refused: sayable("none") },
    colors: hatStyleItems(hatColorReferences, ownForm("hatColor")),
    shapes: hatStyleItems(hatShapeReferences, ownForm("hatShape")),
    hatModeKeys: HAT_ACTIONS.map((action) => ({
      keys: HAT_ACTION_KEYS[action] === "" ? "" : `⌃${HAT_ACTION_KEYS[action].toUpperCase()}`,
      action,
    })),
    actionWords,
  };
}
