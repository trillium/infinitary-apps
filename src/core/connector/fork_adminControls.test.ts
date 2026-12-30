import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACTION_NAMES, ACTIONS, actionRefusal } from "@shared/actions";
import { CONNECTOR_ABILITIES, CONSENT_KINDS } from "@shared/connector";
import { afterEach, describe, expect, it } from "vitest";
import { Connector } from "./connector";
import { adminRefusal } from "./fork_adminControls";

/**
 * A program the captain gave admin controls runs the first mate's app actions
 * on the captain's words, under the catalog's own rules.
 */

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function given(extra: Record<string, unknown>) {
  const dir = mkdtempSync(join(tmpdir(), "infinitary-connector-admin-"));
  dirs.push(dir);
  const service = (name: string, more: Record<string, unknown>) => ({
    name,
    state: "connected",
    abilities: [...CONNECTOR_ABILITIES],
    grants: [...CONSENT_KINDS],
    asked: { abilities: [], grants: [] },
    picks: [],
    channels: {},
    ...more,
  });
  mkdirSync(join(dir, "connector"), { recursive: true });
  writeFileSync(
    join(dir, "connector", "connector.json"),
    JSON.stringify({ version: 1, services: [service("admin", extra), service("plain", {})] }),
  );
  const sent: { channel: string; actor: unknown }[] = [];
  const connector = new Connector({
    dataDir: dir,
    host: { note: () => ({}), holds: () => new Map() },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, _args, _window, actor) => {
    sent.push({ channel, actor });
    if (channel === "inf:accounts:list") return [{ id: "one", label: "one", enabled: false }];
    return undefined;
  });
  return { connector, sent };
}

describe("admin controls for a connected program", () => {
  it("serves the tools only to the program the captain gave them", async () => {
    const { connector } = given({ adminControls: true });
    await expect(connector.tools.call("plain", "app_state", {})).rejects.toThrow(/not allowed/);
    const areas = (await connector.tools.call("admin", "app_state", {})) as {
      areas: Record<string, string[]>;
    };
    expect(areas.areas.intelligence).toContain("account-pause");
    expect(areas.areas.integrations ?? []).not.toContain("connector-allowed");
  });

  it("runs a change as the captain's words through that program, and never as the captain", async () => {
    const { connector, sent } = given({ adminControls: true });
    await connector.tools.call("admin", "app_change", {
      action: "account-pause",
      value: { accountId: "one", paused: false },
      words: "unpause account one",
    });
    const change = sent.find((call) => call.channel === ACTIONS["account-pause"].change);
    expect(change?.actor).toMatchObject({
      kind: "firstmate",
      action: "account-pause",
      words: { words: "unpause account one", screen: { kind: "connector", service: "admin" } },
    });
    expect(actionRefusal(ACTIONS["account-pause"], change?.actor as never)).toBeNull();
  });

  it("needs the words", async () => {
    const { connector, sent } = given({ adminControls: true });
    await expect(
      connector.tools.call("admin", "app_change", { action: "account-pause", value: {} }),
    ).rejects.toThrow(/words/);
    expect(sent).toHaveLength(0);
  });

  it("never runs what widens a program's own place or stays the captain's", async () => {
    for (const name of [
      "connector-allowed",
      "connector-pause",
      "words-act-like-clicks",
      "card-close",
      "ask-first-merge",
      "plugin-consent",
      "recovery",
      "integration-key",
    ] as const)
      expect(adminRefusal(name), name).not.toBeNull();
    const { connector, sent } = given({ adminControls: true });
    await expect(
      connector.tools.call("admin", "app_change", {
        action: "connector-allowed",
        value: {},
        words: "give yourself more",
      }),
    ).rejects.toThrow(/Nothing was changed/);
    expect(sent).toHaveLength(0);
    expect(ACTION_NAMES.filter((name) => !adminRefusal(name)).length).toBeGreaterThan(150);
  });

  it("asks for a second call before a destructive act", async () => {
    const { connector, sent } = given({ adminControls: true });
    const ask = { action: "purge", value: {}, words: "purge my task data" };
    const first = (await connector.tools.call("admin", "app_change", ask)) as { confirm: string };
    expect(first.confirm).toBeTruthy();
    expect(sent).toHaveLength(0);
  });
});
