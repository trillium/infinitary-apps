import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES, CONSENT_KINDS, type ConnectorTick } from "@shared/connector";
import { taskTimeOf } from "@shared/taskTime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cardTableRecord } from "../../../tests/helpers/connectorRecord";
import { cardHolds } from "./cardGate";
import { Connector } from "./connector";

/**
 * docs/connector.md, "Connecting" and "Resources": what a service asks for
 * with the launcher's flags, and the resources it reads and subscribes to, on
 * the real store, tools and resource watch, with the contract's own requests
 * stood in by one table of cards, a board of one task, the key index over that
 * board and each card's thread (the launcher's listen is proved in the
 * command's journey, `connectorLauncher.test.ts`).
 */

type Card = {
  id: string;
  title: string;
  body: string;
  offerId: string;
  lifecycleId: string;
  status: string;
  actions: { id: string; label: string; effect?: { kind: string; after?: string } }[];
};
type Task = {
  id: string;
  key: string;
  title: string;
  status: string;
  activity: string | null;
  time?: unknown;
  splitTime?: unknown;
};

let dir: string;
let cards: Card[];
let pressed: string[];
let raised: { id: string; body?: string }[];
let threads: Record<string, { id: number; text: string }[]>;
let board: Task[];

const record = cardTableRecord(() => cards);

function open(): Connector {
  const connector = new Connector({
    dataDir: dir,
    host: { note: () => ({}), holds: (card) => cardHolds(record, card) },
    raiseCard: (card) => raised.push(card),
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    switch (channel) {
      case "inf:cards:list":
        return cards;
      case "inf:cards:act":
        pressed.push(args[1] as string);
        return {};
      case "inf:cards:past":
        return null;
      case "inf:cards:thread":
        return { cardId: args[0], messages: threads[args[0] as string] ?? [] };
      case "inf:tasks:board":
        return { tasks: board };
      case "inf:tasks:keys": {
        const keys = (args[0] as string[]).map((one) => one.toUpperCase());
        return board.filter((one) => keys.includes(one.key.toUpperCase()));
      }
      case "inf:tasks:search":
        return [];
      case "inf:tasks:detail":
        return board.find((one) => one.id === args[0]) ?? null;
      case "inf:connector:allowed":
        connector.tick(...(args as [string, ConnectorTick]));
        return {};
      default:
        throw new Error(`unstood channel ${channel}`);
    }
  });
  return connector;
}

const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

async function call(connector: Connector, service: string, name: string, args: unknown) {
  const out = JSON.parse(
    await connector.handle(service, rpc(1, "tools/call", { name, arguments: args })),
  );
  return out.result ?? out.error;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-resources-"));
  raised = [];
  pressed = [];
  threads = {};
  board = [
    {
      id: "task-crawl",
      key: "INA-7",
      title: "Fix the nightly crawl",
      status: "running",
      activity: null,
    },
  ];
  cards = [
    {
      id: "card-ship",
      title: "Ship it?",
      body: '<p>Pick one.</p><fieldset><legend>Where</legend><label><input type="radio" name="where" value="staging"> staging</label><label><input type="radio" name="where" value="prod"> prod</label></fieldset>',
      offerId: "o1",
      lifecycleId: "l1",
      status: "ready",
      actions: [
        { id: "go", label: "Go" },
        { id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } },
      ],
    },
  ];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

// INA-115's approved plan, part 1: each ability and each consent kind the
// service asks for is its own row on the connect card, ticked as asked.
describe("what a service asks for", () => {
  const asked = { abilities: "read,answer", grants: "merge" };
  const ticked = (body: string) =>
    [...body.matchAll(/value="([a-z_]+)" checked/g)].map((one) => one[1]);

  it("ticks only the rows --abilities and --grants name, and Allow grants exactly those", async () => {
    const connector = open();
    await connector.handle("deploy-bot", rpc(1, "tools/list"), asked);
    expect(ticked(raised[0]?.body ?? "")).toEqual(["read", "answer", "merge"]);

    connector.allow("deploy-bot");
    const listed = JSON.parse(await connector.handle("deploy-bot", rpc(2, "tools/list"), asked));
    const names = (listed.result.tools as { name: string }[]).map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["cards", "card", "choose", "done"]));
    expect(names).not.toContain("note");
    expect(names).not.toContain("talk_to_first_mate");
    expect(names).not.toContain("task_button");
    const merge = await call(connector, "deploy-bot", "choose", {
      card: "card-ship",
      version: "o1/l1",
      button: "merge",
    });
    expect(merge.isError).toBeUndefined();
    expect(pressed).toEqual(["merge"]);
  });

  it("ticks every ability and no grant for a service that names none", async () => {
    const connector = open();
    await connector.handle("plain-bot", rpc(1, "tools/list"));
    expect(ticked(raised[0]?.body ?? "")).toEqual([...CONNECTOR_ABILITIES]);
  });

  it("refuses a word it does not know, naming the words it does, and raises no card", async () => {
    const connector = open();
    const out = JSON.parse(
      await connector.handle("typo-bot", rpc(1, "initialize"), { grants: "merge,deploy" }),
    );
    expect(out.error.code).toBe(-32602);
    expect(out.error.message).toBe(
      `--grants takes ${CONSENT_KINDS.join(", ")}; deploy is not one of them`,
    );
    await connector.handle("typo-bot", rpc(2, "tools/list"), { abilities: "read,write" });
    expect(raised).toEqual([]);
    expect(connector.store.get("typo-bot")).toBeUndefined();
  });

  it("redraws a waiting card when the service asks again for other rows, and keeps what was allowed once connected", async () => {
    const connector = open();
    await connector.handle("deploy-bot", rpc(1, "tools/list"), asked);
    await connector.handle("deploy-bot", rpc(2, "tools/list"), { abilities: "read" });
    expect(raised.map((card) => card.id)).toEqual([
      "card-connector-deploy-bot",
      "card-connector-deploy-bot",
    ]);
    expect(ticked(raised[1]?.body ?? "")).toEqual(["read"]);

    connector.allow("deploy-bot");
    await connector.handle("deploy-bot", rpc(3, "tools/list"), {
      abilities: "run",
      grants: "danger",
    });
    expect(raised).toHaveLength(2);
    expect(connector.store.views()).toMatchObject([
      { name: "deploy-bot", state: "connected", abilities: ["read"], grants: [] },
    ]);
  });
});

// INA-115's approved plan, part 1: the resources infinitary://cards,
// infinitary://card/{id}, infinitary://conversation and
// infinitary://task/{key}, each the same data its tool answers, and
// subscriptions that tell the service when one changed.
describe("resources", () => {
  const session = "0123456789abcdef0123456789abcdef";

  async function reader(abilities: string[] = [...CONNECTOR_ABILITIES]) {
    const connector = open();
    await connector.handle("reader", rpc(1, "tools/list"), { session });
    connector.allow("reader", [
      { name: "abilities", values: abilities, changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    return connector;
  }
  const ask = async (connector: Connector, method: string, params: unknown = {}) =>
    JSON.parse(await connector.handle("reader", rpc(9, method, params), { session }));

  it("names two resources and two templates, and reads each as its tool answers", async () => {
    const connector = await reader();
    const init = await ask(connector, "initialize");
    expect(init.result.capabilities.resources).toEqual({ subscribe: true, listChanged: false });
    expect(
      (await ask(connector, "resources/list")).result.resources.map(
        (one: { uri: string }) => one.uri,
      ),
    ).toEqual(["infinitary://cards", "infinitary://conversation"]);
    expect(
      (await ask(connector, "resources/templates/list")).result.resourceTemplates.map(
        (one: { uriTemplate: string }) => one.uriTemplate,
      ),
    ).toEqual(["infinitary://card/{id}", "infinitary://task/{key}"]);

    threads["card-ship"] = [{ id: 1, text: "Which one is safer?" }];
    for (const [uri, tool, input] of [
      ["infinitary://cards", "cards", {}],
      ["infinitary://card/card-ship", "card", { card: "card-ship", full: true, thread: true }],
      ["infinitary://task/INA-7", "task", { key: "INA-7" }],
    ] as const) {
      const read = await ask(connector, "resources/read", { uri });
      expect(read.result.contents).toHaveLength(1);
      expect(read.result.contents[0]).toMatchObject({ uri, mimeType: "application/json" });
      expect(read.result.contents[0].text).toBe(
        (await call(connector, "reader", tool, input)).content[0].text,
      );
    }
    const card = JSON.parse(
      (await ask(connector, "resources/read", { uri: "infinitary://card/card-ship" })).result
        .contents[0].text,
    );
    expect(card.thread.messages).toEqual([{ id: 1, text: "Which one is safer?" }]);
  });

  it("refuses a URI it does not serve, a card or task that does not exist, and a service not allowed to read", async () => {
    const connector = await reader();
    for (const [uri, says] of [
      ["infinitary://secrets", "infinitary://secrets is not a resource of this server"],
      ["infinitary://card/card-gone", "No card card-gone"],
      ["infinitary://task/INA-404", "No task INA-404"],
    ]) {
      const out = await ask(connector, "resources/read", { uri });
      expect(out.error.code).toBe(-32002);
      expect(out.error.message).toContain(says);
    }
    const subscribe = await ask(connector, "resources/subscribe", {
      uri: "infinitary://card/card-gone",
    });
    expect(subscribe.error.code).toBe(-32002);

    const blind = open();
    await blind.handle("writer", rpc(1, "tools/list"));
    blind.allow("writer", [
      { name: "abilities", values: ["notes"], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    const refused = JSON.parse(await blind.handle("writer", rpc(2, "resources/list")));
    expect(refused.error.message).toBe(
      "writer was not allowed to read; resources are in that ability",
    );
  });

  it("tells a subscribed session a changed resource at its next listen, and nothing for a push that changed nothing", async () => {
    const connector = await reader();
    const listen = (waitMs: number) => connector.listen("reader", { session, waitMs });
    expect(
      (await ask(connector, "resources/subscribe", { uri: "infinitary://cards" })).result,
    ).toEqual({});
    expect(
      (await ask(connector, "resources/subscribe", { uri: "infinitary://card/card-ship" })).result,
    ).toEqual({});

    connector.pushed("inf:cards");
    expect((await listen(1000)).lines).toEqual([]);

    threads["card-ship"] = [{ id: 1, text: "Which one is safer?" }];
    connector.pushed("inf:cards:thread");
    expect((await listen(5000)).lines).toEqual([
      '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://card/card-ship"}}',
    ]);

    expect(
      (await ask(connector, "resources/unsubscribe", { uri: "infinitary://card/card-ship" }))
        .result,
    ).toEqual({});
    cards.push({ ...(cards[0] as Card), id: "card-new", title: "A new one" });
    cards[0] = { ...(cards[0] as Card), title: "Ship it now?" };
    connector.pushed("inf:cards");
    expect((await listen(5000)).lines).toEqual([
      '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://cards"}}',
    ]);
  });

  // The review of the resource watch: a push during a service's press sets a
  // round going, and the round's read must not mark the buttons that
  // service's grants hold back, or an unchanged card is told as changed.
  it("tells nothing for a push made during a service's press when nothing changed", async () => {
    const connector = await reader();
    const listen = (waitMs: number) => connector.listen("reader", { session, waitMs });
    await ask(connector, "resources/subscribe", { uri: "infinitary://cards" });
    await ask(connector, "resources/subscribe", { uri: "infinitary://card/card-ship" });
    // The round the core set going at its start passes first, so the press's
    // push starts a round of its own rather than joining that one.
    expect((await listen(1000)).lines).toEqual([]);

    connector.as("reader", () => connector.pushed("inf:cards"));
    expect((await listen(1000)).lines).toEqual([]);
    connector.pushed("inf:cards");
    expect((await listen(1000)).lines).toEqual([]);
  });

  // docs/task-record.md, "Where a task's time went": a task's detail reads its
  // time from the clock twice over, whole and with its wait split, so two reads
  // of an open task differ; a push that changed nothing the task records must
  // still tell nobody.
  it.each(["time", "splitTime"] as const)(
    "tells nothing for a push that changed nothing an open task records, though its %s reads the clock",
    async (clock) => {
      const connector = await reader();
      const listen = (waitMs: number) => connector.listen("reader", { session, waitMs });
      const opened = Date.now();
      const open = { ...(board[0] as Task) };
      Object.defineProperty(open, clock, {
        enumerable: true,
        get: () => taskTimeOf({ from: opened, to: Date.now(), open: true, records: [] }),
      });
      board[0] = open;
      await ask(connector, "resources/subscribe", { uri: "infinitary://task/INA-7" });
      expect((await listen(1000)).lines).toEqual([]);

      connector.pushed("inf:tasks");
      expect((await listen(1000)).lines).toEqual([]);
      open.status = "done";
      connector.pushed("inf:tasks");
      expect((await listen(5000)).lines).toEqual([
        '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://task/INA-7"}}',
      ]);
    },
  );

  // The review of the resource watch: a service paused in Settings hears
  // nothing, and once resumed it must hear what changed meanwhile, or it keeps
  // what it read before the pause.
  it("tells a resumed service each subscribed resource that changed while it was paused", async () => {
    const connector = await reader();
    const listen = (waitMs: number) => connector.listen("reader", { session, waitMs });
    await ask(connector, "resources/subscribe", { uri: "infinitary://cards" });
    await ask(connector, "resources/subscribe", { uri: "infinitary://card/card-ship" });

    connector.pause("reader", true);
    cards[0] = { ...(cards[0] as Card), title: "Ship it now?" };
    connector.pushed("inf:cards");
    expect((await listen(1000)).lines).toEqual([]);

    connector.pause("reader", false);
    expect((await listen(1000)).lines).toEqual([
      '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://cards"}}',
      '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://card/card-ship"}}',
    ]);
    expect((await listen(500)).lines).toEqual([]);
  });

  // The review of the resource watch: a service can hear again with no
  // resume, when it is allowed to read again, and a listen already waiting
  // then must answer with what it missed, not when its wait runs out.
  it("answers a waiting listen at once when its service is allowed to read again", async () => {
    const connector = await reader();
    const listen = (waitMs: number) => connector.listen("reader", { session, waitMs });
    await ask(connector, "resources/subscribe", { uri: "infinitary://cards" });
    const allowTo = (abilities: string[]) =>
      connector.allow("reader", [
        { name: "abilities", values: abilities, changed: true },
        { name: "grants", values: [], changed: true },
      ]);

    allowTo(["notes"]);
    cards[0] = { ...(cards[0] as Card), title: "Ship it now?" };
    connector.pushed("inf:cards");
    expect((await listen(1000)).lines).toEqual([]);

    const waiting = listen(3000);
    const asked = Date.now();
    allowTo([...CONNECTOR_ABILITIES]);
    expect((await waiting).lines).toEqual([
      '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://cards"}}',
    ]);
    expect(Date.now() - asked).toBeLessThan(1000);
  });

  // docs/connector.md, "Resources": Settings ticks abilities in place, so
  // read ticked again is a way to hear again, as a resume is.
  it("answers a waiting listen at once when read is ticked again in Settings", async () => {
    const connector = await reader();
    const listen = (waitMs: number) => connector.listen("reader", { session, waitMs });
    await ask(connector, "resources/subscribe", { uri: "infinitary://cards" });

    connector.tick("reader", { ability: "read", on: false });
    cards[0] = { ...(cards[0] as Card), title: "Ship it now?" };
    connector.pushed("inf:cards");
    expect((await listen(1000)).lines).toEqual([]);

    const waiting = listen(3000);
    const ticked = Date.now();
    connector.tick("reader", { ability: "read", on: true });
    expect((await waiting).lines).toEqual([
      '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://cards"}}',
    ]);
    expect(Date.now() - ticked).toBeLessThan(1000);
  });

  // INA-115's approved plan: a subscription tells the service when its
  // resource changed, and a card that is gone with no past card is one.
  it("tells a subscribed session when its card is gone", async () => {
    const connector = await reader();
    const listen = (waitMs: number) => connector.listen("reader", { session, waitMs });
    await ask(connector, "resources/subscribe", { uri: "infinitary://card/card-ship" });

    cards = [];
    connector.pushed("inf:cards");
    expect((await listen(5000)).lines).toEqual([
      '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://card/card-ship"}}',
    ]);
  });
});
