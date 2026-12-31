import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTION_NAMES, ACTIONS, type ActionLine, type ActionName } from "@shared/actions";
import { WHOLE_GROUNDS, WHOLE_SETTINGS_TABLE } from "@shared/fork_wholeSettingsTable";
import { invokeContract } from "@shared/ipc";
import { describe, expect, it } from "vitest";
import { ADMIN_ACT_NAMES } from "../connector/fork_adminActs";
import {
  WHOLE_HOME_CHANNELS,
  wholeFieldsOf,
  wholeReaches,
  wholeTableProblems,
} from "./fork_wholeSettingsHandlers";

const EVERY = [...ACTION_NAMES, ...ADMIN_ACT_NAMES];
const offered = Object.entries(WHOLE_SETTINGS_TABLE).filter(([, entry]) => entry.how === "offer");
const left = Object.entries(WHOLE_SETTINGS_TABLE).filter(([, entry]) => entry.how === "left");

describe("the phone's table of every setting", () => {
  it("names every line of the action catalog and every act outside it once, drawable and worded", () => {
    expect(wholeTableProblems()).toEqual([]);
    expect(Object.keys(WHOLE_SETTINGS_TABLE).sort()).toEqual([...EVERY].sort());
  });

  it("fails for a setting added to the catalog until it is offered or left out", () => {
    expect(wholeTableProblems([...EVERY, "a-new-setting"])).toEqual([
      "a-new-setting: a setting WHOLE_SETTINGS_TABLE does not name; offer it on the phone or leave it out with its ground",
    ]);
  });

  it("fails for a setting offered that the page cannot draw, name or send", () => {
    const problems = wholeTableProblems(EVERY, {
      ...WHOLE_SETTINGS_TABLE,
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
      "early-reset: agrees names nothing, which is no switch of its value",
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
