import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTION_NAMES, ACTIONS, type ActionLine, type ActionName } from "@shared/actions";
import {
  WHOLE_DEFAULT_LABELS,
  WHOLE_GROUNDS,
  WHOLE_ROWS_NOT_SETTINGS,
  WHOLE_SETTINGS_BESIDE,
  WHOLE_SETTINGS_TABLE,
  type WholeEntry,
  type WholeLeft,
} from "@shared/fork_wholeSettingsTable";
import { MESSAGES } from "@shared/i18n/messages.generated";
import { type CoreInvokeChannel, invokeContract } from "@shared/ipc";
import { SETTINGS_PLACES } from "@shared/settingsPlaces";
import { describe, expect, it } from "vitest";
import { ADMIN_ACT_NAMES, adminAct } from "../connector/fork_adminActs";
import { hiddenRequest } from "../toolActivity/credentialRequests";
import {
  WHOLE_ANSWER_ROWS,
  WHOLE_HOME_CHANNELS,
  wholeChoiceWord,
  wholeFieldsOf,
  wholeLabelMessage,
  wholeReaches,
  wholeTitleMessage,
  wholeWhyMessage,
} from "./fork_wholeSettingsHandlers";

const EVERY = [...ACTION_NAMES, ...ADMIN_ACT_NAMES];
const offered = Object.entries(WHOLE_SETTINGS_TABLE).filter(([, entry]) => entry.how === "offer");
const left = Object.entries({ ...WHOLE_SETTINGS_TABLE, ...WHOLE_SETTINGS_BESIDE }).filter(
  ([, entry]) => entry.how === "left",
);

const worded = (name: string) => Object.hasOwn(MESSAGES, name);

const PROBLEM = {
  unnamed: (id: string) =>
    `${id}: a setting WHOLE_SETTINGS_TABLE does not name; offer it on the phone or leave it out with its ground`,
  unknown: (id: string) =>
    `${id}: the table names a setting that is neither a catalog line nor an act`,
  both: (id: string) => `${id}: named beside the table, and a catalog line or an act too`,
  place: (id: string, place: string) => `${id}: no Settings row is named ${place}`,
  row: (place: string) =>
    `${place}: a row of Settings no entry names; name it as an entry's place, among its also, or beside the table`,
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
  undrawn: (id: string, key: string) =>
    `${id}: carried goes with ${key}, which the row does not draw`,
  unlabeled: (id: string, field: string) => `${id}: its field ${field} has no label`,
  label: (id: string, name: string, field: string) => `${id}: no message ${name} labels ${field}`,
  choice: (id: string, field: string, choice: string | number) =>
    `${id}: its field ${field} has no words for the choice ${choice}`,
};

/**
 * Each way the tables are out of step with the settings they name; empty
 * when every setting is offered or left out once, each offered one can be
 * drawn and sent, each word it shows is in the catalog, and every row of the
 * computer's Settings is named.
 */
function wholeTableProblems(
  names: readonly string[] = EVERY,
  table: Readonly<Record<string, WholeEntry>> = WHOLE_SETTINGS_TABLE,
  beside: Readonly<Record<string, WholeLeft>> = WHOLE_SETTINGS_BESIDE,
  rows: readonly string[] = SETTINGS_PLACES.map((one) => one.item),
): string[] {
  const problems: string[] = [];
  for (const name of names) if (!Object.hasOwn(table, name)) problems.push(PROBLEM.unnamed(name));
  const stoodFor = new Set<string>(WHOLE_ROWS_NOT_SETTINGS);
  const entries: [string, WholeEntry, boolean][] = [
    ...Object.entries(table).map(([id, entry]): [string, WholeEntry, boolean] => [
      id,
      entry,
      false,
    ]),
    ...Object.entries(beside).map(([id, entry]): [string, WholeEntry, boolean] => [
      id,
      entry,
      true,
    ]),
  ];
  for (const [id, entry, own] of entries) {
    if (own && (names.includes(id) || Object.hasOwn(table, id))) problems.push(PROBLEM.both(id));
    if (!own && !names.includes(id)) {
      problems.push(PROBLEM.unknown(id));
      continue;
    }
    for (const place of [entry.place, ...(entry.also ?? [])]) {
      if (!place) continue;
      stoodFor.add(place);
      if (!rows.includes(place)) problems.push(PROBLEM.place(id, place));
    }
    if (!entry.place && !adminAct(id) && !worded(wholeTitleMessage(id)))
      problems.push(PROBLEM.title(id, wholeTitleMessage(id)));
    if (entry.how === "left") {
      if (!worded(wholeWhyMessage(entry.ground)))
        problems.push(PROBLEM.why(id, wholeWhyMessage(entry.ground)));
      continue;
    }
    if (entry.section === "secrets") problems.push(PROBLEM.secrets(id));
    const shaped = wholeFieldsOf(id);
    if (!shaped) {
      problems.push(PROBLEM.editor(id));
      continue;
    }
    if (Object.hasOwn(ACTIONS, id)) {
      const change = (ACTIONS[id as ActionName] as ActionLine).change;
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
      ["carried", entry.carried],
    ] as const)
      for (const key of Object.keys(keys ?? {}))
        if (!known.has(key)) problems.push(PROBLEM.lacks(id, what, key));
    const undrawn = (name: string) =>
      Object.hasOwn(entry.fixed ?? {}, name) || Object.hasOwn(entry.carried ?? {}, name);
    for (const drawn of new Set(Object.values(entry.carried ?? {})))
      if (!known.has(drawn) || undrawn(drawn)) problems.push(PROBLEM.undrawn(id, drawn));
    for (const key of entry.agrees ?? [])
      if (shaped.find((field) => field.name === key)?.kind !== "switch")
        problems.push(PROBLEM.agrees(id, key));
    for (const field of shaped) {
      if (undrawn(field.name)) continue;
      const leaf = field.name.split(".").at(-1) ?? field.name;
      const label = entry.labels?.[field.name] ?? WHOLE_DEFAULT_LABELS[leaf];
      if (!label) problems.push(PROBLEM.unlabeled(id, field.name));
      else if (!worded(wholeLabelMessage(label)))
        problems.push(PROBLEM.label(id, wholeLabelMessage(label), field.name));
      // A choice the computer lists is named by that list; one of the value's own takes Settings' word for it.
      if (!entry.targets?.[field.name])
        for (const choice of field.options ?? [])
          if (!wholeChoiceWord(id, field.name, choice))
            problems.push(PROBLEM.choice(id, field.name, choice));
    }
  }
  for (const row of rows) if (!stoodFor.has(row)) problems.push(PROBLEM.row(row));
  return problems;
}

describe("the phone's table of every setting", () => {
  it("names every line of the action catalog, every act outside it and every row of Settings once, drawable and worded", () => {
    expect(wholeTableProblems()).toEqual([]);
    expect(Object.keys(WHOLE_SETTINGS_TABLE).sort()).toEqual([...EVERY].sort());
  });

  it("fails for a row added to the computer's Settings until an entry names it", () => {
    expect(
      wholeTableProblems(EVERY, WHOLE_SETTINGS_TABLE, WHOLE_SETTINGS_BESIDE, [
        ...SETTINGS_PLACES.map((one) => one.item),
        "a-new-row",
      ]),
    ).toEqual([
      "a-new-row: a row of Settings no entry names; name it as an entry's place, among its also, or beside the table",
    ]);
  });

  it("fails for a setting beside the table that a list already names, or that no words name", () => {
    expect(
      wholeTableProblems(EVERY, WHOLE_SETTINGS_TABLE, {
        ...WHOLE_SETTINGS_BESIDE,
        purge: { how: "left", section: "general", ground: "there", place: "purge-task-data" },
        "no-such-thing": { how: "left", section: "general", ground: "there" },
      }),
    ).toEqual([
      "purge: named beside the table, and a catalog line or an act too",
      "no-such-thing: no message forkWholeTNoSuchThing names it",
    ]);
  });

  it("reads a row's own answer only for a row it offers", () => {
    expect(WHOLE_ANSWER_ROWS.filter((id) => WHOLE_SETTINGS_TABLE[id]?.how !== "offer")).toEqual([]);
  });

  it("fails for a setting added to the catalog until it is offered or left out", () => {
    expect(wholeTableProblems([...EVERY, "a-new-setting"])).toEqual([
      "a-new-setting: a setting WHOLE_SETTINGS_TABLE does not name; offer it on the phone or leave it out with its ground",
    ]);
  });

  it("fails for a setting offered that the page cannot draw, name or send", () => {
    const problems = wholeTableProblems(EVERY, {
      ...WHOLE_SETTINGS_TABLE,
      "automation-state": {
        how: "offer",
        section: "automation",
        labels: { id: "automation", change: "choice" },
      },
      direction: { how: "offer", section: "general" },
      "show-settings": { how: "offer", section: "general", labels: { nothing: "on" } },
      "device-address": { how: "offer", section: "devices" },
      "secret-end-read": { how: "offer", section: "secrets" },
      "update-check": { how: "offer", section: "general" },
      "early-reset": {
        how: "offer",
        section: "subscriptions",
        place: "early-reset",
        agrees: ["nothing"],
        carried: { nothing: "enabled", enabled: "nowhere" },
      },
      gone: { how: "left", section: "general", ground: "card" },
    });
    expect(problems).toEqual([
      "update-check: inf:update:check stays with the first mate's computer",
      "show-settings: inf:settings:show stays with the first mate's computer",
      "show-settings: labels names nothing, which its value lacks",
      "show-settings: its field section has no label",
      "show-settings: its field item has no label",
      "direction: its value takes an editor of its own; leave it out as editor",
      "early-reset: carried names nothing, which its value lacks",
      "early-reset: carried goes with enabled, which the row does not draw",
      "early-reset: carried goes with nowhere, which the row does not draw",
      "early-reset: agrees names nothing, which is no switch of its value",
      "automation-state: its field change has no words for the choice pause",
      "automation-state: its field change has no words for the choice resume",
      "secret-end-read: Secrets is never served to a phone",
      "secret-end-read: inf:secrets:action can carry a key, or answers a link that lets its holder in",
      "secret-end-read: its field id has no label",
      "device-address: the line sends no request of its own",
      "gone: the table names a setting that is neither a catalog line nor an act",
    ]);
  });

  it("reaches the first mate's computer's own requests only for its window's look and its start at login", () => {
    const home = new Set<string>();
    for (const [id] of offered) {
      if (!Object.hasOwn(ACTIONS, id)) continue;
      const change = (ACTIONS[id as ActionName] as ActionLine)
        .change as keyof typeof invokeContract;
      if ((invokeContract[change] as { reach?: string }).reach !== "views") home.add(change);
    }
    expect([...home].sort()).toEqual([...WHOLE_HOME_CHANNELS].sort());
  });

  it("lets an act send only what a row may send: a paired device's own requests, reads, and those two", () => {
    expect(wholeReaches("inf:voice-service:set")).toBe(true);
    expect(wholeReaches("inf:presence:get")).toBe(true);
    expect(wholeReaches("inf:settings:appearance:set")).toBe(true);
    expect(wholeReaches("inf:run-web-view:reach")).toBe(false);
    expect(wholeReaches("inf:update:install")).toBe(false);
    expect(wholeReaches("inf:no-such-request")).toBe(false);
    expect(wholeReaches("toString")).toBe(false);
  });

  it("offers no setting of Secrets, and none whose value is typed as a secret's value", () => {
    expect(offered.filter(([, entry]) => entry.section === "secrets")).toEqual([]);
    expect(left.filter(([, entry]) => entry.section === "secrets").map(([id]) => id)).toEqual([
      "secrets-page",
      "secret-end-read",
      "secret-cancel-use",
      "secret-end-allowance",
      "secret-rule-remove",
      "secret-always",
      "secret-forget",
      "secrets-on-copy",
    ]);
    const typed = offered.flatMap(([id]) =>
      (wholeFieldsOf(id) ?? [])
        .filter((field) =>
          /(key|token|secret|password|passcode)$/i.test(field.name.split(".").at(-1) ?? ""),
        )
        .map((field) => `${id}.${field.name}`),
    );
    // `key` on these names a model by its provider and id, never a kept key.
    expect(typed).toEqual([
      "crew-slots.key",
      "crew-speed.key",
      "crew-reasoning.key",
      "crew-simple-only.key",
      "persistent-reasoning.key",
    ]);
  });

  it("lists every setting it leaves out, with its ground, in the page that documents it", () => {
    const page = readFileSync(
      join(import.meta.dirname, "../../../docs/helper/fork_whole-settings.md"),
      "utf8",
    );
    for (const ground of WHOLE_GROUNDS) {
      const row = page.split("\n").find((line) => line.startsWith(`| \`${ground}\` |`));
      expect(row, `the ${ground} row`).toBeDefined();
      const named = [...(row ?? "").matchAll(/`([a-z0-9-]+)`/g)].map((match) => match[1]).slice(1);
      expect(named.sort(), `the settings left out as ${ground}`).toEqual(
        left
          .filter(([, entry]) => entry.how === "left" && entry.ground === ground)
          .map(([id]) => id)
          .sort(),
      );
    }
    expect(page).toContain(`${offered.length} settings`);
    expect(page).toContain(`${left.length} are left out`);
  });
});
