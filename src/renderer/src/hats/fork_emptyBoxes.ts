import { type EmptyBoxKind, type NoHintBox, SECRET_AUTOCOMPLETE } from "@shared/hats";

/**
 * What names an empty text box for a hat (docs/hats.md, "Empty boxes"):
 * its hint, which is its placeholder, or, with none, what the answer to
 * `noHintBox` says. `frameHatsScript.ts` repeats these rules for a card's
 * page; keep the two together.
 */
type Field = HTMLTextAreaElement | HTMLInputElement;

/** The input types a person types words into: the boxes that wear a hat while empty. */
const TEXT_ENTRY_TYPES = /^(text|search|url|tel|email|password|number)$/;

/** Whether this element is a box a person types in, which wears a hat while it is empty. */
export function isEntryBox(node: Element): node is Field {
  if (node instanceof HTMLTextAreaElement) return true;
  return node instanceof HTMLInputElement && TEXT_ENTRY_TYPES.test(node.type || "text");
}

/**
 * A password, one-time code or card-number box. Its value is never read, so a
 * secret box wears a hat for taking its cursor only.
 */
export function isSecretBox(field: Field): boolean {
  return (
    (field instanceof HTMLInputElement && field.type === "password") ||
    SECRET_AUTOCOMPLETE.test(field.autocomplete || "")
  );
}

/** The box's accessible name: its aria-label, the element it is labelled by, its label or its title. */
export function accessibleName(field: Field): string {
  const direct = field.getAttribute("aria-label")?.trim();
  if (direct) return direct;
  const by = field.getAttribute("aria-labelledby");
  if (by) {
    const named = by
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
      .filter(Boolean)
      .join(" ");
    if (named) return named;
  }
  const label = [...(field.labels ?? [])]
    .map((one) => one.textContent?.trim() ?? "")
    .find((text) => text !== "");
  return label ?? field.title?.trim() ?? "";
}

/** The first word of a hint or name, which is the word the hat sits over. */
export function firstWord(text: string): string {
  return /\S+/.exec(text)?.[0] ?? "";
}

/** The letter a tag shows: the first letter of the box's name, or of its kind of box. */
export function tagLetter(field: Field): string {
  const named = [...accessibleName(field)].find((char) => /\p{L}/u.test(char));
  if (named) return named.toLowerCase();
  const kind = field instanceof HTMLInputElement ? (field.type || "text").charAt(0) : "t";
  return /\p{L}/u.test(kind) ? kind : "t";
}

/** What an empty box shows to wear a hat, or null when the answer leaves it bare. */
export function emptyBoxLabel(
  field: Field,
  noHint: NoHintBox,
): { kind: EmptyBoxKind; text: string } | null {
  const hint = field.placeholder.trim();
  if (hint) return { kind: "hint", text: hint };
  if (noHint === "bare") return null;
  if (noHint === "name") {
    const name = accessibleName(field);
    if (name) return { kind: "name", text: name };
  }
  return { kind: "tag", text: tagLetter(field) };
}
