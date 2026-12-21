import type { CheatsheetData, CheatsheetItem, CheatsheetSection } from "./data";

/** Splits a spoken form into plain words and `<capture>` parts, which the page draws muted. */
export function spokenParts(form: string): { text: string; capture: boolean }[] {
  return form
    .split(/(<[^>]+>)/)
    .filter((part) => part !== "")
    .map((part) => ({ text: part, capture: part.startsWith("<") && part.endsWith(">") }));
}

/** True when the item, one of its spoken forms or its meaning holds every word of the query. */
export function itemMatches(item: CheatsheetItem, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = item.variations
    .map((variation) => `${variation.spokenForm} ${variation.description}`)
    .join(" ")
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/** The sections kept to the items that match, and without a section left empty. */
export function filterSections(sections: CheatsheetSection[], query: string): CheatsheetSection[] {
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => itemMatches(item, query)),
    }))
    .filter((section) => section.items.length > 0);
}

/** The items of one section of the data, by its id; none when Cursorless has no such section. */
export function sectionItems(data: CheatsheetData, id: string): CheatsheetItem[] {
  return data.sections.find((section) => section.id === id)?.items ?? [];
}

/** Colors and shapes keep only those the hats read names as on; `null` (unread) keeps all. */
export function onlyOn(items: CheatsheetItem[], on: string[] | null): CheatsheetItem[] {
  return on === null ? items : items.filter((item) => on.includes(item.id));
}
