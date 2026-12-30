import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { englishOf } from "@shared/i18n/said";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { asTheCommand } from "../askedFromTheCommand";
import type { TypedWake } from "../orchestrator/wakes";
import { FIRSTMATE_RECIPIENT, InboxStore } from "../storage/inboxStore";
import { startHomeConnector } from "./homeConnector";

/**
 * The wake-up seat through the connector's own door (docs/connector.md,
 * "The wake-up seat"): the JSON-RPC line a connected program sends
 * (`Connector.handle`), the tick Settings sends (`Connector.tick`), and the
 * view Settings draws. The contract's requests are stood in by one table.
 */

const TASK = { id: "task-12", key: "FORK-12", title: "Guard the rail" };
const report: TypedWake = {
  facts: {
    kind: "report",
    task: TASK,
    crewmate: "crewmate 61",
    excerpt: "Pushed the guardrail branch.",
    filed: [],
    cards: [],
  },
};

let dir: string;
let steered: unknown[][];

function open() {
  const inbox = new InboxStore(freshDatabase());
  let views: () => { name: string; wakeUps?: true }[] = () => [];
  const { connector, seat } = startHomeConnector({
    dataDir: dir,
    note: () => ({}),
    startTask: async () => ({ taskId: "new" }),
    record: {} as never,
    raiseCard: () => {},
    withdrawCard: () => {},
    activity: () => {},
    integrations: {
      connectorsThrough: (read) => {
        views = read;
      },
      changed: () => {},
    },
    consent: { setConnectorConsent: () => {} },
    emit: () => {},
    screens: { devices: () => [], ownName: "ultra", now: () => Date.now() },
    style: () => "",
    seat: {
      inbox,
      now: () => Date.now(),
      english: englishOf,
      tasks: {
        get: (id) => (id === TASK.id ? TASK : undefined),
        byKey: (key) => (key === TASK.key ? TASK : undefined),
        note: () => {},
      },
    },
  });
  connector.bind(async (channel, args) => {
    switch (channel) {
      case "inf:tasks:keys":
        return (args[0] as string[]).some((key) => key.toUpperCase() === TASK.key) ? [TASK] : [];
      case "inf:task:steer":
        steered.push(args);
        return { ok: true };
      case "inf:connector:allowed":
        // As the dispatcher's handler does, under whoever asks.
        return connector.tick(args[0] as string, args[1] as never);
      default:
        throw new Error(`unstood channel ${channel}`);
    }
  });
  const rpc = async (service: string, method: string, params: unknown = {}) => {
    const out = JSON.parse(
      await connector.handle(service, JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })),
    );
    return out.result ?? out.error;
  };
  const tool = async (service: string, name: string, args: unknown = {}) => {
    const out = await rpc(service, "tools/call", { name, arguments: args });
    const text = out.content?.[0]?.text as string;
    return {
      refused: out.isError === true,
      text,
      value: out.isError ? undefined : JSON.parse(text),
    };
  };
  const connect = async (service: string, abilities: string[], grants: string[] = []) => {
    await rpc(service, "tools/list");
    connector.allow(service, [
      { name: "abilities", values: abilities, changed: true },
      { name: "grants", values: grants, changed: true },
    ]);
  };
  const served = () => {
    const rows = inbox.pending(FIRSTMATE_RECIPIENT);
    inbox.markDelivered(rows.map((row) => row.id));
    inbox.ack(rows.map((row) => row.id));
    return rows;
  };
  const arrive = () => inbox.enqueue(FIRSTMATE_RECIPIENT, report, TASK.id, "crewmate-report");
  return { connector, seat, inbox, rpc, tool, connect, served, arrive, views: () => views() };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-seat-"));
  steered = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the wake-up seat's switch", () => {
  it("goes on for a connected program from the window's tick, and Settings reads it on", async () => {
    const { connector, seat, connect, views } = open();
    await connect("duet", ["read", "talk"]);
    expect(views().find((one) => one.name === "duet")?.wakeUps).toBeUndefined();
    expect(connector.tick("duet", { wakeUps: true })).toBe(true);
    expect(seat?.on()).toBe("duet");
    expect(views().find((one) => one.name === "duet")?.wakeUps).toBe(true);
    expect(connector.tick("duet", { wakeUps: false })).toBe(true);
    expect(seat?.on()).toBeUndefined();
    expect(views().find((one) => one.name === "duet")?.wakeUps).toBeUndefined();
  });

  it("is refused to the command, on and off", async () => {
    const { connector, seat, connect } = open();
    await connect("duet", ["read", "talk"]);
    expect(() => asTheCommand(() => connector.tick("duet", { wakeUps: true }))).toThrow(
      /Only the captain turns the wake-up seat on or off/,
    );
    expect(seat?.on()).toBeUndefined();
    connector.tick("duet", { wakeUps: true });
    expect(() => asTheCommand(() => connector.tick("duet", { wakeUps: false }))).toThrow(
      /Nothing changed for duet/,
    );
    expect(seat?.on()).toBe("duet");
  });

  it("is refused to a program that holds every ability and the connector consent, for itself and for another", async () => {
    const { connector, seat, connect, tool } = open();
    await connect("admin", ["read", "talk", "answer", "run", "notes"], ["connector"]);
    await connect("duet", ["read", "talk"]);
    // The one tool that reaches a program's ticks sends only abilities and consents by name.
    for (const program of ["admin", "duet"]) {
      const asked = await tool("admin", "allow_program", { program, add: ["wakeUps"] });
      expect(asked.refused).toBe(true);
    }
    // And the tick itself refuses whoever asks through a program.
    expect(() => connector.as("admin", () => connector.tick("admin", { wakeUps: true }))).toThrow(
      /Only the captain turns the wake-up seat on or off/,
    );
    expect(seat?.on()).toBeUndefined();
    connector.tick("duet", { wakeUps: true });
    expect(() => connector.as("admin", () => connector.tick("duet", { wakeUps: false }))).toThrow(
      /Nothing changed for duet/,
    );
    expect(seat?.on()).toBe("duet");
  });

  it("does not go on for a program that is paused, pending or limited to one project", async () => {
    const { connector, seat, connect, rpc } = open();
    await rpc("waiting", "tools/list");
    expect(connector.tick("waiting", { wakeUps: true })).toBe(false);
    await connect("duet", ["read", "talk"]);
    connector.pause("duet", true);
    expect(connector.tick("duet", { wakeUps: true })).toBe(false);
    connector.pause("duet", false);
    connector.tick("duet", { project: "p1" });
    expect(connector.tick("duet", { wakeUps: true })).toBe(false);
    expect(seat?.on()).toBeUndefined();
  });

  it("does not go on for a program that cannot both read and answer its wake-ups", async () => {
    const { connector, seat, connect } = open();
    await connect("reader", ["read", "notes", "answer", "run"]);
    await connect("talker", ["talk", "notes", "answer", "run"]);
    expect(connector.tick("reader", { wakeUps: true })).toBe(false);
    expect(connector.tick("talker", { wakeUps: true })).toBe(false);
    expect(seat?.on()).toBeUndefined();
    // Ticking what it lacked, or Allow everything, lets it hold the seat.
    connector.tick("reader", { ability: "talk", on: true });
    expect(connector.tick("reader", { wakeUps: true })).toBe(true);
    expect(seat?.on()).toBe("reader");
    connector.tick("talker", { everything: true });
    expect(connector.tick("talker", { wakeUps: true })).toBe(true);
    expect(seat?.on()).toBe("talker");
  });

  it("ends when Allow everything goes off for a program whose own ticks lack talk", async () => {
    const { connector, seat, connect, arrive, served } = open();
    await connect("reader", ["read"]);
    connector.tick("reader", { everything: true });
    connector.tick("reader", { wakeUps: true });
    const id = arrive();
    expect(served()).toEqual([]);
    connector.tick("reader", { everything: false });
    expect(seat?.on()).toBeUndefined();
    expect(served().map((row) => [row.id, row.facts?.kind])).toEqual([[id, "report"]]);
  });

  it.each([
    ["paused", (c: ReturnType<typeof open>["connector"]) => c.pause("duet", true)],
    ["removed", (c: ReturnType<typeof open>["connector"]) => c.remove("duet")],
    [
      "limited to one project",
      (c: ReturnType<typeof open>["connector"]) => c.tick("duet", { project: "p1" }),
    ],
    [
      "no longer allowed to read",
      (c: ReturnType<typeof open>["connector"]) => c.tick("duet", { ability: "read", on: false }),
    ],
    [
      "no longer allowed to talk",
      (c: ReturnType<typeof open>["connector"]) => c.tick("duet", { ability: "talk", on: false }),
    ],
  ])("ends when the program is %s, and its held wake-up goes on unchanged", async (_how, end) => {
    const { connector, seat, connect, arrive, served } = open();
    await connect("duet", ["read", "talk"]);
    connector.tick("duet", { wakeUps: true });
    const id = arrive();
    expect(served()).toEqual([]);
    end(connector);
    expect(seat?.on()).toBeUndefined();
    expect(served().map((row) => [row.id, row.facts?.kind])).toEqual([[id, "report"]]);
  });
});

describe("the wake-up seat's tools", () => {
  it("lists wake_ups under read and wake_up under talk", async () => {
    const { connect, rpc } = open();
    await connect("reader", ["read"]);
    await connect("duet", ["read", "talk"]);
    const names = async (service: string) =>
      ((await rpc(service, "tools/list")).tools as { name: string }[]).map((one) => one.name);
    expect(await names("reader")).toContain("wake_ups");
    expect(await names("reader")).not.toContain("wake_up");
    expect(await names("duet")).toEqual(expect.arrayContaining(["wake_ups", "wake_up"]));
  });

  it("serves a program limited to one project neither", async () => {
    const { connector, connect, tool } = open();
    await connect("client", ["read", "answer"]);
    connector.tick("client", { project: "p1" });
    expect((await tool("client", "wake_ups")).text).toContain("limited to one project");
  });

  it("answers off with where the captain turns it on, and refuses wake_up", async () => {
    const { connect, tool, arrive } = open();
    await connect("duet", ["read", "talk"]);
    const id = arrive();
    const read = await tool("duet", "wake_ups");
    expect(read.value).toMatchObject({ seat: "off", wake_ups: [] });
    expect(read.value.note).toContain("Only the captain turns it on");
    const act = await tool("duet", "wake_up", { id: `w${id}`, do: "pass" });
    expect(act.refused).toBe(true);
    expect(act.text).toContain("wake-up seat is off for duet");
  });

  it("keeps another program's wake-ups from a program that does not hold the seat", async () => {
    const { connector, connect, tool, arrive } = open();
    await connect("duet", ["read", "talk"]);
    await connect("scribe", ["read", "talk"]);
    connector.tick("duet", { wakeUps: true });
    const id = arrive();
    expect((await tool("scribe", "wake_ups")).value).toMatchObject({ seat: "off", wake_ups: [] });
    expect((await tool("scribe", "wake_up", { id: `w${id}`, do: "pass" })).refused).toBe(true);
    expect((await tool("duet", "wake_ups")).value.wake_ups).toHaveLength(1);
  });

  it("reads, steers through its own tool and answers, and the record names the steer the app saw", async () => {
    const { connector, connect, tool, arrive, served } = open();
    await connect("duet", ["read", "talk"]);
    connector.tick("duet", { wakeUps: true });
    const id = arrive();
    const read = await tool("duet", "wake_ups");
    expect(read.value.wake_ups[0]).toMatchObject({
      id: `w${id}`,
      kind: "report",
      from: "crewmate-report",
      about: TASK.key,
    });
    expect(read.value.wake_ups[0].words).toContain("Pushed the guardrail branch.");
    expect(
      (await tool("duet", "steer_task", { key: TASK.key, words: "Run the tests." })).value,
    ).toEqual({ task: TASK.key, steered: "yes" });
    const answered = await tool("duet", "wake_up", {
      id: `w${id}`,
      do: "answer",
      words: "Asked for a test run.",
      choices: [{ what: "Asked for a test run", state: "done" }],
    });
    expect(answered.value).toMatchObject({ id: `w${id}`, answered: "yes" });
    expect(steered).toHaveLength(1);
    const rows = served();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      origin: "agent",
      facts: {
        kind: "connector-handled",
        program: "duet",
        outcome: "answered",
        calls: [{ tool: "steer_task", about: TASK.key, words: "Run the tests." }],
      },
    });
  });

  it("refuses an input the tool does not take", async () => {
    const { connector, connect, tool } = open();
    await connect("duet", ["read", "talk"]);
    connector.tick("duet", { wakeUps: true });
    for (const args of [
      { id: "7", do: "pass" },
      { id: "w7", do: "drop" },
      { id: "w7", do: "answer", words: "x", choices: [{ what: "y", state: "maybe" }] },
    ])
      expect((await tool("duet", "wake_up", args)).refused).toBe(true);
  });
});
