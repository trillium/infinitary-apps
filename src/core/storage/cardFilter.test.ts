import { describe, expect, it } from "vitest";
import { type CardFacts, meets, readCardFilter, withOpenDefault } from "./cardFilter";

/**
 * Intent (FORK-697): one card search with a Mongo-style JSON filter,
 * validated on the server: an unknown field or bad operator is refused by
 * name, dates mean what they say, and a filter that names no status stays
 * on open cards.
 */

const card = (facts: Partial<CardFacts> = {}): CardFacts => ({
  id: "card-grants",
  open: true,
  title: "Review the grants page",
  from: () => "crewmate",
  created: new Date(2026, 10, 30, 9).getTime(),
  updated: () => new Date(2026, 10, 30, 9).getTime(),
  words: () => "",
  projectId: () => undefined,
  screenStep: () => undefined,
  ...facts,
});
const ended = (at: Date, facts: Partial<CardFacts> = {}) =>
  card({ open: false, ended: at.getTime(), updated: () => at.getTime(), ...facts });
const finds = (filter: unknown, one: CardFacts) => meets(one, readCardFilter(filter));
/** The same, as the search runs it: open cards only unless the filter says otherwise. */
const searches = (filter: unknown, one: CardFacts) =>
  meets(one, withOpenDefault(readCardFilter(filter)).condition);

describe("a filter the search does not know", () => {
  it.each([
    [{ owner: "me" }, 'filter: no field "owner"; the fields are status, title'],
    [{ $or: [{ status: "open" }] }, 'filter: no field "$or"'],
    [{ status: "archived" }, 'filter.status is open, closed or all, not "archived"'],
    [{ from: "captain" }, 'filter.from is crewmate, firstmate or host, not "captain"'],
    [{ title: { regex: "gr.*" } }, 'filter.title: no operator "regex"; it takes contains'],
    [{ title: "grants" }, 'filter.title takes {"contains": "words"}, not "grants"'],
    [{ body: { contains: "  " } }, 'filter.body.contains takes words, not "  "'],
    [{ task: 696 }, "filter.task takes a task's key, not 696"],
    [{ created: { since: "2026-12-01" } }, 'filter.created: no operator "since"; it takes after'],
    [{ closed: {} }, "filter.closed takes after, before or both"],
    [{ updated: { after: "last week" } }, 'filter.updated.after takes a day, such as "2026-12-01"'],
    [{ updated: { after: "2026-02-30" } }, 'not "2026-02-30"'],
    [{ updated: { after: "2026-12-01T09:30" } }, "a time with its zone"],
    [{ or: { status: "open" } }, "filter.or takes a list of filters"],
    [{ or: [] }, "filter.or takes a list of filters"],
    [{ or: [{ status: "open" }, { ttle: 1 }] }, 'filter.or[1]: no field "ttle"'],
    [{ not: {} }, "filter.not names no condition"],
    ["status:closed", 'filter takes an object of conditions, such as {"status": "closed"}'],
    [null, "filter takes an object of conditions"],
  ])("%j is refused by name", (filter, words) => {
    expect(() => readCardFilter(filter)).toThrow(words);
  });

  it("refuses groups too deep or conditions too many to test against a whole history, whatever the request's size", () => {
    let deep: Record<string, unknown> = { status: "open" };
    for (let level = 0; level < 5_000; level += 1) deep = { not: deep };
    expect(() => readCardFilter(deep)).toThrow("past 8 groups inside groups");
    const many = { or: Array.from({ length: 65 }, (_, n) => ({ title: { contains: `w${n}` } })) };
    expect(() => readCardFilter(many)).toThrow("past 64 conditions in one filter");
  });
});

describe("a date", () => {
  const days = (day: number, hour = 0) => new Date(2026, 11, day, hour);

  it("leaves out the whole day it names, on this computer's clock", () => {
    const after = { status: "closed", updated: { after: "2026-12-01" } };
    expect(finds(after, ended(days(1, 23)))).toBe(false);
    expect(finds(after, ended(days(2)))).toBe(true);
    const before = { closed: { before: "2026-12-01" } };
    expect(finds(before, ended(days(1)))).toBe(false);
    expect(finds(before, ended(new Date(days(1).getTime() - 1)))).toBe(true);
  });

  it("with a time and zone leaves out only that moment", () => {
    const moment = new Date("2026-12-01T09:30:00Z");
    const after = { created: { after: "2026-12-01T10:30:00+01:00" } };
    expect(finds(after, card({ created: moment.getTime() }))).toBe(false);
    expect(finds(after, card({ created: moment.getTime() + 1 }))).toBe(true);
  });

  it("reads a card ended before the day but changed after it as changed since, and an open one as never closed", () => {
    const late = ended(new Date(2026, 10, 20), { updated: () => days(3).getTime() });
    expect(finds({ updated: { after: "2026-12-01" } }, late)).toBe(true);
    expect(finds({ updated: { after: "2026-11-10", before: "2026-12-02" } }, late)).toBe(false);
    expect(finds({ closed: { after: "2026-01-01" } }, card())).toBe(false);
  });
});

describe("a filter that names no status", () => {
  const old = ended(new Date(2026, 10, 30), { taskId: "t-696" });

  it("reads open cards only", () => {
    const either = { or: [{ from: "crewmate" }, { title: { contains: "merge" } }] };
    expect(searches(either, card())).toBe(true);
    expect(searches(either, old)).toBe(false);
    expect(searches({ ...either, status: "all" }, old)).toBe(true);
  });

  it("reads ended ones too when it asks for a task's cards or a closed date, and not when it only rules a task out", () => {
    const task = { task: "t-696" };
    expect(searches(task, old)).toBe(true);
    expect(searches({ and: [task, { title: { contains: "GRANTS" } }] }, old)).toBe(true);
    expect(searches({ closed: { after: "2026-11-29" } }, old)).toBe(true);
    expect(searches({ not: { task: "t-1" } }, old)).toBe(false);
    expect(searches({ or: [task, { from: "crewmate" }] }, old)).toBe(false);
  });
});

/**
 * Intent (the approved screen-steps plan, FORK-1511): the connector's cards
 * read filters on `screen_step`, and an unknown kind is refused naming what
 * passes.
 */
describe("the screen_step filter", () => {
  const signIn = {
    where: "task browser",
    kind: "sign-in" as const,
    whyOnlyYou: "Only you know the password",
  };
  const secrets = {
    where: "MacBook",
    kind: "secrets" as const,
    whyOnlyYou: "Only you tick what moves in",
  };

  it("true finds only the cards that carry a screen step", () => {
    expect(finds({ screen_step: true }, card({ screenStep: () => signIn }))).toBe(true);
    expect(finds({ screen_step: true }, card())).toBe(false);
  });

  it("where finds the cards at that place, in any case, and no card at another", () => {
    const at = (where: string) =>
      finds({ screen_step: { where } }, card({ screenStep: () => secrets }));
    expect(at("macbook")).toBe(true);
    expect(at("task browser")).toBe(false);
  });

  it("kind finds the cards of that kind, and combines with where", () => {
    const one = card({ screenStep: () => signIn });
    expect(finds({ screen_step: { kind: "sign-in" } }, one)).toBe(true);
    expect(finds({ screen_step: { kind: "secrets" } }, one)).toBe(false);
    expect(finds({ screen_step: { kind: "sign-in", where: "MacBook" } }, one)).toBe(false);
  });

  it("an unknown kind is refused with the kinds that pass, and a bare object is refused", () => {
    expect(() => readCardFilter({ screen_step: { kind: "fingerprint" } })).toThrow(
      'filter.screen_step.kind is sign-in, code, password, privacy-switch, secrets, terminal, by-hand or look, not "fingerprint"',
    );
    expect(() => readCardFilter({ screen_step: {} })).toThrow("filter.screen_step takes true");
    expect(() => readCardFilter({ screen_step: false })).toThrow("filter.screen_step takes true");
  });

  it("is found among the fields a refusal lists", () => {
    expect(() => readCardFilter({ owner: "me" })).toThrow(
      "created, updated, closed and screen_step",
    );
  });
});
