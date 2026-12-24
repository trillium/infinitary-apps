import { HAT_ACTION_KEYS, HAT_ACTIONS } from "@shared/hats";
import type {
  CheatsheetData,
  CheatsheetItem,
  CheatsheetSection,
} from "../../../panels/cursorless/data";
import { getDefaultCheatsheetInfo } from "../cursorless/lib-common/cheatsheet/getCheatsheetInfo";
import { hatColorReferences, hatShapeReferences } from "../cursorless/lib-common/references";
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
 * `scripts/generate-cursorless-cheatsheet.ts` writes the result beside the
 * panel, and `src/renderer/src/hats/cheatsheetBuild.test.ts` fails when that file is
 * stale.
 */

/** The sections whose rows the window keeps by their reference id; `all` keeps every row. */
const KEPT_SECTIONS: Readonly<Record<string, readonly string[] | "all">> = {
  destinations: "all",
  scopes: WORKING_SCOPES,
  modifiers: WORKING_MODIFIERS,
  pairedDelimiters: WORKING_PAIRS,
  specialMarks: WORKING_MARKS,
};

/** Every color and shape with its spoken form, whether or not Cursorless turns it on by default: the card keeps the ones on in Settings. */
function hatStyleItems(
  references: Readonly<Record<string, { name: string; defaultSpokenForm: string }>>,
): CheatsheetItem[] {
  return Object.entries(references).map(([id, { name, defaultSpokenForm }]) => ({
    id,
    variations: [{ spokenForm: defaultSpokenForm, description: name }],
  }));
}

type Rows = Readonly<Record<string, { where: string; means?: string } | undefined>>;

export function buildCheatsheetData(): CheatsheetData {
  const info = getDefaultCheatsheetInfo();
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

  // A kept id Cursorless no longer has fails the build, so the list cannot silently shrink.
  for (const [id, kept] of Object.entries(KEPT_SECTIONS)) {
    if (kept === "all") continue;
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
    // i18n-exempt: Cursorless's own section name, written into the generated data file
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
    colors: hatStyleItems(hatColorReferences),
    shapes: hatStyleItems(hatShapeReferences),
    hatModeKeys: HAT_ACTIONS.map((action) => ({
      keys: HAT_ACTION_KEYS[action] === "" ? "" : `⌃${HAT_ACTION_KEYS[action].toUpperCase()}`,
      action,
    })),
  };
}
