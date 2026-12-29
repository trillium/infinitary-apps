import { isDeepStrictEqual } from "node:util";
import { INTEGRATION_RULE_WORDS } from "../../shared/integrations";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What names a row of a list, so the same row is compared before and after. */
function rowKey(row: unknown): string | undefined {
  if (!isObject(row)) return undefined;
  const key = row.id ?? row.name;
  return typeof key === "string" ? key : undefined;
}

/**
 * The part of a line's value that an act changed, from the value read before
 * and after: a row of a list keeps only the fields that differ beside its id
 * or name, so Activity names what moved and not the whole list.
 */
export function changedPart(
  before: unknown,
  after: unknown,
): { before: unknown; after: unknown } | undefined {
  if (isDeepStrictEqual(before, after)) return undefined;
  if (Array.isArray(before) && Array.isArray(after)) {
    const keys = [...new Set([...before, ...after].map(rowKey))];
    if (keys.every((key) => key !== undefined)) {
      const was: unknown[] = [];
      const now: unknown[] = [];
      for (const key of keys) {
        const one = changedPart(
          before.find((row) => rowKey(row) === key),
          after.find((row) => rowKey(row) === key),
        );
        if (one) {
          was.push(one.before);
          now.push(one.after);
        }
      }
      return { before: was, after: now };
    }
    return { before, after };
  }
  if (isObject(before) && isObject(after)) {
    // The name rides beside the id: a computer's id is a UUID a person cannot read.
    const named = (row: Json): Json => ({
      ...("id" in row ? { id: row.id } : {}),
      ...("name" in row ? { name: row.name } : {}),
    });
    const was: Json = named(before);
    const now: Json = named(after);
    for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (field === "id" || field === "name") continue;
      const one = changedPart(before[field], after[field]);
      if (!one) continue;
      was[field] = one.before;
      now[field] = one.after;
    }
    return { before: was, after: now };
  }
  return { before, after };
}

/** The two switches on a computer's row, by the words Settings gives them. */
// i18n-exempt: activity trail words beside its sibling lines; fork-only words stay English
const FIELD_LABELS: Record<string, string> = {
  work: "can take work",
  control: "can control your first mate",
};

/**
 * A changed value as a person reads it: a row by its name (its id only when
 * it has none), each field that moved as words, a switch as on or off, an
 * integration rule by the word Settings shows, and the list's own field name
 * left out. The raw value stays on the operation, where undo reads it.
 */
export function plainValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(plainValue).filter(Boolean).join("; ");
  if (typeof value === "boolean") return value ? "on" : "off";
  if (!isObject(value)) return String(value);
  const { id, name, ...fields } = value;
  const label = [typeof name === "string" ? name : id]
    .filter((one) => typeof one === "string")
    .join("");
  const parts = Object.entries(fields)
    .map(([field, one]) => {
      const text =
        field === "rule" && typeof one === "string" && one in INTEGRATION_RULE_WORDS
          ? INTEGRATION_RULE_WORDS[one as keyof typeof INTEGRATION_RULE_WORDS]
          : plainValue(one);
      if (!text) return "";
      if (Array.isArray(one) || field === "rule") return text;
      const words = FIELD_LABELS[field] ?? field.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      return `${words}: ${text}`;
    })
    .filter(Boolean);
  return [label, parts.join(", ")].filter(Boolean).join(" ");
}

const cut = (text: string, limit: number) =>
  text.length > limit ? `${text.slice(0, limit - 3)}...` : text;

/**
 * The one Activity line of an act run on the captain's words: what they said,
 * where it came from, what ran, what changed and how to take it back. The
 * trail and an arrival both write it, so the line reads the same either way.
 */
export function onWordsLine(facts: {
  words: string;
  screen: string;
  done: string;
  before?: unknown;
  after?: unknown;
  canUndo?: boolean;
}): string {
  const was = plainValue(facts.before);
  const now = plainValue(facts.after);
  const moved = was && now && was !== now ? `. Was ${cut(was, 160)}, now ${cut(now, 160)}` : "";
  // i18n-exempt: activity trail line matching its sibling lines; fork-only words stay English
  return `On your words (“${cut(facts.words, 120)}”, from ${facts.screen}): ${facts.done}${moved}${facts.canUndo ? ". Say undo that to put it back" : ""}`;
}
