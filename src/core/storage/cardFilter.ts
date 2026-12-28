import { CARD_SEARCH_FIELDS, CARD_SEARCH_GROUPS, CARD_SEARCH_STATUSES } from "@shared/cardSearch";
import { type CardAuthor, cardAuthorSchema } from "@shared/cards";
import { SCREEN_STEP_KINDS, type ScreenStep } from "@shared/fork_screenStep";
import { foldForSearch } from "@shared/searchText";
import { cutText } from "@shared/textCut";

/**
 * The card search's filter (docs/connector.md, "Searching cards"): reads the
 * JSON a program sent into conditions, refusing in words what it does not
 * know, and says whether a card meets them. The conditions are plain data,
 * so the record process takes them as they are.
 */

/** A filter or cursor the search refuses; its words name what was wrong and what passes. */
export class CardSearchError extends Error {}

/** Groups inside groups, and conditions in all, that one filter may hold: each ended card is tested against every one. */
export const CARD_FILTER_DEPTH_MAX = 8;
export const CARD_FILTER_CONDITIONS_MAX = 64;

type CardStatusAsked = (typeof CARD_SEARCH_STATUSES)[number];
type DateField = "created" | "updated" | "closed";

export type CardCondition =
  | { on: "and" | "or"; each: CardCondition[] }
  | { on: "not"; one: CardCondition }
  | { on: "status"; status: CardStatusAsked }
  /** `contains` is folded and spaced as `searchable` leaves a card's own words. */
  | { on: "title" | "body"; contains: string }
  /** The task as written, or once found its id, with the cards its timeline names, which may be filed elsewhere. */
  | { on: "task"; task: string; cards?: string[] }
  /** The project as written, or once found its id. */
  | { on: "project"; project: string }
  | { on: "from"; from: CardAuthor }
  /** Cards marked for the captain's screen, and with `where` only those at that place (compared in any case). */
  | { on: "screen_step"; where?: string; kind?: (typeof SCREEN_STEP_KINDS)[number] }
  /** Milliseconds since the epoch: at or after `since`, and before `until`. */
  | { on: DateField; since?: number; until?: number };

/** One card as the conditions read it; what costs a read of its own is asked for only when a condition needs it. */
export type CardFacts = {
  id: string;
  open: boolean;
  title: string;
  taskId?: string;
  created: number;
  ended?: number;
  from(): CardAuthor;
  updated(): number;
  words(): string;
  projectId(): string | undefined;
  screenStep(): ScreenStep | undefined;
};

/** Words as the search compares them: folded like the task search, with every run of space as one. */
export function searchable(text: string): string {
  return foldForSearch(text).replace(/\s+/g, " ").trim();
}

const EVERY_CARD: CardCondition = { on: "and", each: [] };

type Read = { conditions: number };

/** Reads a filter as it was sent; absent or empty, it asks for every card. */
export function readCardFilter(raw: unknown): CardCondition {
  if (raw === undefined) return EVERY_CARD;
  return readGroup(raw, "filter", 0, { conditions: 0 });
}

const listed = (names: readonly string[], join = "and") =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${join} ${names.at(-1)}`;
const shown = (raw: unknown) => cutText(JSON.stringify(raw) ?? String(raw), 80);
const isObject = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw);
const unknownNames = (raw: object, known: readonly string[]) =>
  Object.keys(raw).filter((name) => !known.includes(name));

function readGroup(raw: unknown, at: string, depth: number, read: Read): CardCondition {
  if (!isObject(raw))
    throw new CardSearchError(
      `${at} takes an object of conditions, such as {"status": "closed"}, not ${shown(raw)}`,
    );
  const unknown = unknownNames(raw, [...CARD_SEARCH_FIELDS, ...CARD_SEARCH_GROUPS]);
  if (unknown.length > 0)
    throw new CardSearchError(
      `${at}: no field ${listed(unknown.map(shown))}; the fields are ${listed(CARD_SEARCH_FIELDS)}, and the groups are ${listed(CARD_SEARCH_GROUPS)}`,
    );
  if (depth > CARD_FILTER_DEPTH_MAX)
    throw new CardSearchError(
      `${at} is past ${CARD_FILTER_DEPTH_MAX} groups inside groups; write it with fewer`,
    );
  const each: CardCondition[] = [];
  for (const field of CARD_SEARCH_FIELDS)
    if (Object.hasOwn(raw, field)) each.push(readField(field, raw[field], `${at}.${field}`, read));
  for (const group of ["and", "or"] as const) {
    if (!Object.hasOwn(raw, group)) continue;
    const list = raw[group];
    const inside = `${at}.${group}`;
    if (!Array.isArray(list) || list.length === 0)
      throw new CardSearchError(
        `${inside} takes a list of filters, such as [{"status": "closed"}, {"from": "host"}], not ${shown(list)}`,
      );
    each.push({
      on: group,
      each: cheapFirst(
        list.map((one, index) => readGroup(one, `${inside}[${index}]`, depth + 1, read)),
      ),
    });
  }
  if (Object.hasOwn(raw, "not"))
    each.push({ on: "not", one: readGroup(raw.not, `${at}.not`, depth + 1, read) });
  if (each.length === 0 && depth > 0)
    throw new CardSearchError(
      `${at} names no condition; give it a field, such as {"status": "closed"}`,
    );
  const [only] = each;
  return each.length === 1 && only ? only : { on: "and", each: cheapFirst(each) };
}

function readField(
  field: (typeof CARD_SEARCH_FIELDS)[number],
  raw: unknown,
  at: string,
  read: Read,
): CardCondition {
  read.conditions += 1;
  if (read.conditions > CARD_FILTER_CONDITIONS_MAX)
    throw new CardSearchError(
      `${at} is past ${CARD_FILTER_CONDITIONS_MAX} conditions in one filter; search in parts`,
    );
  switch (field) {
    case "status":
      return { on: field, status: oneOf(raw, CARD_SEARCH_STATUSES, at) };
    case "from":
      return { on: field, from: oneOf(raw, cardAuthorSchema.options, at) };
    case "title":
    case "body":
      return { on: field, contains: readContains(raw, at) };
    case "task":
      return { on: field, task: readName(raw, at, field) };
    case "project":
      return { on: field, project: readName(raw, at, field) };
    case "created":
    case "updated":
    case "closed":
      return { on: field, ...readDates(raw, at) };
    case "screen_step":
      return readScreenStepCondition(raw, at);
  }
}

/**
 * `true` asks for the marked cards, `{"where": "macbook"}` for the ones at a
 * place, and `{"kind": "sign-in"}` for the ones of a kind; the two can go together.
 */
function readScreenStepCondition(raw: unknown, at: string): CardCondition {
  const example = `true, {"where": "task browser"} or {"kind": "sign-in"}`;
  if (raw === true) return { on: "screen_step" };
  if (!isObject(raw) || Object.keys(raw).length === 0)
    throw new CardSearchError(`${at} takes ${example}, not ${shown(raw)}`);
  knownOperators(raw, ["where", "kind"], at, example);
  const where = Object.hasOwn(raw, "where")
    ? readName(raw.where, `${at}.where`, "place")
    : undefined;
  const kind = Object.hasOwn(raw, "kind")
    ? oneOf(raw.kind, SCREEN_STEP_KINDS, `${at}.kind`)
    : undefined;
  return {
    on: "screen_step",
    ...(where !== undefined ? { where } : {}),
    ...(kind !== undefined ? { kind } : {}),
  };
}

function oneOf<Value extends string>(raw: unknown, values: readonly Value[], at: string): Value {
  const value = values.find((one) => one === raw);
  if (value === undefined)
    throw new CardSearchError(`${at} is ${listed(values, "or")}, not ${shown(raw)}`);
  return value;
}

function readName(raw: unknown, at: string, of: "task" | "project" | "place"): string {
  if (typeof raw !== "string" || !raw.trim())
    throw new CardSearchError(
      `${at} takes ${of === "task" ? "a task's key" : of === "place" ? "a place, such as a computer's name or task browser" : "a project's key or name"}, not ${shown(raw)}`,
    );
  return raw.trim();
}

function knownOperators(
  raw: Record<string, unknown>,
  known: readonly string[],
  at: string,
  example: string,
): void {
  const unknown = unknownNames(raw, known);
  if (unknown.length > 0)
    throw new CardSearchError(
      `${at}: no operator ${listed(unknown.map(shown))}; it takes ${listed(known)}, such as ${example}`,
    );
}

function readContains(raw: unknown, at: string): string {
  const example = `{"contains": "words"}`;
  if (!isObject(raw)) throw new CardSearchError(`${at} takes ${example}, not ${shown(raw)}`);
  knownOperators(raw, ["contains"], at, example);
  const words = raw.contains;
  if (typeof words !== "string" || !searchable(words))
    throw new CardSearchError(`${at}.contains takes words, not ${shown(words)}`);
  return searchable(words);
}

function readDates(raw: unknown, at: string): { since?: number; until?: number } {
  const example = `{"after": "2026-12-01"}`;
  if (!isObject(raw) || Object.keys(raw).length === 0)
    throw new CardSearchError(
      `${at} takes after, before or both, such as ${example}, not ${shown(raw)}`,
    );
  knownOperators(raw, ["after", "before"], at, example);
  return {
    ...(Object.hasOwn(raw, "after") ? { since: readDate(raw.after, `${at}.after`).end } : {}),
    ...(Object.hasOwn(raw, "before") ? { until: readDate(raw.before, `${at}.before`).start } : {}),
  };
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MOMENT = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * A date as the span it names, so after and before both leave it out: a day
 * runs from its midnight to the next on this computer's clock, and a moment
 * is its one millisecond.
 */
function readDate(raw: unknown, at: string): { start: number; end: number } {
  const written = typeof raw === "string" ? raw.trim() : "";
  const day = daySpan(written);
  if (day) return day;
  const moment = MOMENT.exec(written);
  const start = moment && daySpan(moment[1] ?? "") ? Date.parse(written) : Number.NaN;
  if (Number.isNaN(start))
    throw new CardSearchError(
      `${at} takes a day, such as "2026-12-01", or a time with its zone, such as "2026-12-01T09:30:00Z", not ${shown(raw)}`,
    );
  return { start, end: start + 1 };
}

function daySpan(written: string): { start: number; end: number } | undefined {
  const [, year, month, day] = (DAY.exec(written) ?? []).map(Number);
  if (year === undefined || month === undefined || day === undefined) return undefined;
  const start = new Date(year, month - 1, day);
  // Date rolls a day that does not exist, such as February 30, into the next month.
  if (start.getFullYear() !== year || start.getMonth() !== month - 1 || start.getDate() !== day)
    return undefined;
  return { start: start.getTime(), end: new Date(year, month - 1, day + 1).getTime() };
}

/** What a condition costs to test: 0 from the row alone, then a read of the card's history, then of its words. */
function cost(condition: CardCondition): number {
  switch (condition.on) {
    case "and":
    case "or":
      return Math.max(0, ...condition.each.map(cost));
    case "not":
      return cost(condition.one);
    case "from":
    case "updated":
    case "screen_step":
      return 1;
    case "body":
      return 2;
    default:
      return 0;
  }
}

const cheapFirst = (each: CardCondition[]) => each.sort((a, b) => cost(a) - cost(b));

/**
 * The filter as the search runs it: one that names no status reads open
 * cards only, as `cards` does with no filter. A filter that can only be met
 * by one task's cards, or by cards that have ended, already says which cards
 * it wants, so it reads both.
 */
export function withOpenDefault(condition: CardCondition): {
  condition: CardCondition;
  openOnly: boolean;
} {
  if (
    namesField(condition, "status") ||
    needs(condition, (one) => one.on === "task" || one.on === "closed")
  )
    return { condition, openOnly: false };
  return {
    condition: { on: "and", each: [{ on: "status", status: "open" }, condition] },
    openOnly: true,
  };
}

/** Whether the filter has a condition on this field anywhere in it. */
export function namesField(condition: CardCondition, on: CardCondition["on"]): boolean {
  if (condition.on === on) return true;
  if (condition.on === "not") return namesField(condition.one, on);
  return "each" in condition && condition.each.some((one) => namesField(one, on));
}

/** Whether every card the condition lets through met a leaf `test` accepts. */
function needs(condition: CardCondition, test: (leaf: CardCondition) => boolean): boolean {
  switch (condition.on) {
    case "and":
      return condition.each.some((one) => needs(one, test));
    case "or":
      return condition.each.every((one) => needs(one, test));
    case "not":
      return false;
    default:
      return test(condition);
  }
}

/** Whether any open card, or any ended one, could meet the condition; a search skips the read of the rest. */
export function couldMatch(condition: CardCondition, open: boolean): boolean {
  return known(condition, open) !== false;
}

/** The condition's answer when the card's state alone decides it, else undefined. */
function known(condition: CardCondition, open: boolean): boolean | undefined {
  switch (condition.on) {
    case "status":
      return condition.status === "all" || (condition.status === "open") === open;
    case "closed":
      return open ? false : undefined;
    case "not": {
      const one = known(condition.one, open);
      return one === undefined ? undefined : !one;
    }
    case "and": {
      const each = condition.each.map((one) => known(one, open));
      return each.includes(false) ? false : each.includes(undefined) ? undefined : true;
    }
    case "or": {
      const each = condition.each.map((one) => known(one, open));
      return each.includes(true) ? true : each.includes(undefined) ? undefined : false;
    }
    default:
      return undefined;
  }
}

/** The condition with each task and project as the record knows it; `find` refuses one it does not. */
export function resolveCardFilter(
  condition: CardCondition,
  find: {
    task: (written: string) => { task: string; cards?: string[] };
    project: (written: string) => string;
  },
): CardCondition {
  switch (condition.on) {
    case "and":
    case "or":
      return { ...condition, each: condition.each.map((one) => resolveCardFilter(one, find)) };
    case "not":
      return { ...condition, one: resolveCardFilter(condition.one, find) };
    case "task":
      return { on: "task", ...find.task(condition.task) };
    case "project":
      return { on: "project", project: find.project(condition.project) };
    default:
      return condition;
  }
}

export function meets(card: CardFacts, condition: CardCondition): boolean {
  switch (condition.on) {
    case "and":
      return condition.each.every((one) => meets(card, one));
    case "or":
      return condition.each.some((one) => meets(card, one));
    case "not":
      return !meets(card, condition.one);
    case "status":
      return condition.status === "all" || (condition.status === "open") === card.open;
    case "title":
      return searchable(card.title).includes(condition.contains);
    case "body":
      return searchable(card.words()).includes(condition.contains);
    case "task":
      return card.taskId === condition.task || condition.cards?.includes(card.id) === true;
    case "project":
      return card.projectId() === condition.project;
    case "from":
      return card.from() === condition.from;
    case "screen_step": {
      const step = card.screenStep();
      if (!step) return false;
      if (condition.where !== undefined && searchable(step.where) !== searchable(condition.where))
        return false;
      return condition.kind === undefined || step.kind === condition.kind;
    }
    case "created":
      return within(card.created, condition);
    case "closed":
      return card.ended !== undefined && within(card.ended, condition);
    case "updated": {
      // A card changed no earlier than it was raised or ended, which often settles it with no read.
      const floor = Math.max(card.created, card.ended ?? 0);
      if (condition.until !== undefined && floor >= condition.until) return false;
      if (condition.until === undefined && floor >= (condition.since ?? 0)) return true;
      return within(card.updated(), condition);
    }
  }
}

const within = (at: number, span: { since?: number; until?: number }) =>
  at >= (span.since ?? Number.NEGATIVE_INFINITY) && at < (span.until ?? Number.POSITIVE_INFINITY);
