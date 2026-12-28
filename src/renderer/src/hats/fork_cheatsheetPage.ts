import { DEFAULT_HATS } from "@shared/hats";
import * as m from "@shared/i18n/messages.generated";
import type { PanelCheatsheetData, PanelCheatsheetItem } from "@shared/personal/contracts";
import type {
  CheatsheetInfo,
  CheatsheetItem,
  CheatsheetSection,
} from "../cursorless/lib-common/cheatsheet/cheatsheet.types";
import { ACTION_SUPPORT, type ActionSupport } from "./cursorlessSupport";

/**
 * Cursorless's own cheatsheet page for what Infinitary's window answers
 * (docs/hats.md, "The cheatsheet"): the page VS Code's Cursorless writes from
 * its template, with `document.cheatsheetInfo` built from the window's data
 * (`buildCheatsheetData`). `scripts/fork_cursorless-cheatsheet/page.ts` writes
 * it and the fork's page server serves it over HTTP.
 */

/** The sections the page lists, in Cursorless's order, with the window's own after them. */
export function cheatsheetPageInfo(data: PanelCheatsheetData): CheatsheetInfo {
  const on = (items: PanelCheatsheetItem[], switches: Readonly<Record<string, boolean>>) =>
    items.filter((item) => switches[item.id] === true);
  // An item keeps Cursorless's own type; the hat colors and shapes the window lists carry none, so they take theirs.
  const typed = (items: PanelCheatsheetItem[], type: string): CheatsheetItem[] =>
    items.map((item) => ({ id: item.id, type: item.type ?? type, variations: item.variations }));
  const hatKeys: CheatsheetItem[] = data.hatModeKeys
    .filter((key) => key.keys !== "")
    .map((key) => ({
      id: key.action,
      type: "key",
      variations: [{ spokenForm: key.keys, description: key.action }],
    }));
  // What the window refuses by name, in the words the person says it, so a renamed action reads as they say it.
  const rows = ACTION_SUPPORT as Readonly<Record<string, ActionSupport>>;
  const refused: CheatsheetItem[] = Object.entries(rows).flatMap(([id, row]) => {
    const word = data.actionWords[id];
    if (row.where !== "none" || !word) return [];
    const why = row.words?.() ?? m.hatsCheatsheetPageNoMeaning();
    return [{ id, type: "action", variations: [{ spokenForm: word, description: why }] }];
  });
  const [actions, ...rest] = data.sections;
  const cursorless = (section: { id: string; name: string; items: PanelCheatsheetItem[] }) => ({
    id: section.id,
    name: section.name,
    items: typed(section.items, "action"),
  });
  const sections: CheatsheetSection[] = [
    ...(actions ? [cursorless(actions)] : []),
    {
      id: "boxActions",
      name: m.hatsCheatsheetPageBoxActions(),
      items: typed(data.boxActions, "action"),
    },
    ...rest.map(cursorless),
    {
      id: "colors",
      name: m.hatsCheatsheetPageColors(),
      items: typed(on(data.colors, DEFAULT_HATS.colors), "hatColor"),
    },
    {
      id: "shapes",
      name: m.hatsCheatsheetPageShapes(),
      items: typed(on(data.shapes, DEFAULT_HATS.shapes), "hatShape"),
    },
    { id: "hatModeKeys", name: m.hatsCheatsheetPageHatKeys(), items: hatKeys },
    { id: "refused", name: m.hatsCheatsheetPageRefused(), items: refused },
  ];
  // Cursorless's page draws a section with no rows as an empty box, so a section the settings empty is left out.
  return { sections: sections.filter((section) => section.items.length > 0) };
}

/** The template's data script, which Cursorless's own page reads its sections from. */
const DATA_SCRIPT = /(<script id="cheatsheet-data">)[\s\S]*?(<\/script>)/;

/**
 * The page: the template with its data script holding the window's sections.
 * Every `<` in the data is escaped, so a spoken form such as "take <target>"
 * can never close the script early.
 */
export function cheatsheetPageHtml(template: string, data: PanelCheatsheetData): string {
  if (!DATA_SCRIPT.test(template))
    // i18n-exempt: a developer's error for a template that is not Cursorless's page
    throw new Error("The cheatsheet template has no cheatsheet-data script");
  const json = JSON.stringify(cheatsheetPageInfo(data)).replace(/</g, "\\u003c");
  return template.replace(
    DATA_SCRIPT,
    (_all, open: string, close: string) => `${open}document.cheatsheetInfo = ${json};${close}`,
  );
}
