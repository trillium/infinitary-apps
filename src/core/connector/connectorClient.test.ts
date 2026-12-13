import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIENT_TOOLS } from "@shared/connector";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asTheConnector, throughNow } from "../askedFromTheCommand";
import type { TaskRecord } from "../storage/taskRecords";
import { connectorCardGate } from "./cardGate";
import { Connector } from "./connector";
import { ConnectorOutOfScope } from "./grants";

/**
 * docs/connector.md, "A client of one project": a service the captain limited
 * to one project sees and presses that project's open cards and nothing else,
 * with no consent. The real store and tools run; the contract's own requests
 * are stood in by one table of cards, one board and one past card.
 */

const PICTURE = "shot-0123456789abcdef0123456789abcdef.png";
const card = (id: string, taskId: string | undefined, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Title of ${id}`,
  body: `<p>Words of ${id}.</p>`,
  author: "crewmate",
  ...(taskId ? { taskId } : {}),
  offerId: "o1",
  lifecycleId: "l1",
  status: "ready",
  actions: [
    { id: "go", label: "Go" },
    { id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } },
  ],
  ...extra,
});

const SESSION = "0123456789abcdef0123456789abcdef";

let dir: string;
let pressed: { card: string; action: string; through: string | undefined }[];
let open: ReturnType<typeof card>[];
const board = {
  tasks: [
    { id: "t-in", key: "ACME-1", projectId: "p-acme", title: "In", status: "active" },
    { id: "t-out", key: "OTHER-1", projectId: "p-other", title: "Out", status: "active" },
  ],
};
const past = {
  id: "card-old-in",
  taskId: "t-in",
  taskKey: "ACME-1",
  author: "crewmate",
  title: "Old",
  model: "claude-x",
  actions: [{ id: "go", label: "Go", effect: { kind: "close" } }],
  meta: "ACME-1: Secret task title",
  messages: [{ who: "crewmate", text: "internal", contributor: { taskId: "t-in" } }],
  risk: { blast: "low" },
  body: `<p>Old one <img src="${PICTURE}"></p>`,
  ending: { how: "chose", at: Date.parse("2026-12-13T21:00:00.000Z"), label: "Go" },
  answers: [],
};
const pastOut = { ...past, id: "card-old-out", taskId: "t-out", taskKey: "OTHER-1" };

function start(): Connector {
  const connector = new Connector({
    dataDir: dir,
    // The cards closed most recently, newest first, as the core's past list reads them.
    host: { note: () => ({}), closedCards: (limit) => [past, pastOut].slice(0, limit) as never },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    switch (channel) {
      case "inf:cards:list":
        return open;
      case "inf:tasks:board":
        return board;
      case "inf:cards:act":
        pressed.push({
          card: args[0] as string,
          action: args[1] as string,
          through: throughNow(),
        });
        return {};
      case "inf:cards:past":
        return [past, pastOut].find((one) => one.id === args[0]) ?? null;
      case "inf:cards:thread":
        return [{ who: "crewmate", text: "internal" }];
      case "inf:cards:picture":
        return { data: "pixels" };
      case "inf:cards:note-done":
        return {};
      case "inf:cards:file":
        return { data: "file" };
      default:
        throw new Error(`unstood channel ${channel}`);
    }
  });
  return connector;
}

const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

const ask = async (connector: Connector, method: string, params: unknown = {}) =>
  JSON.parse(await connector.handle("acme-client", rpc(9, method, params), { session: SESSION }));

async function call(connector: Connector, name: string, args: unknown) {
  const out = JSON.parse(
    await connector.handle("acme-client", rpc(1, "tools/call", { name, arguments: args })),
  );
  return out.result ?? out.error;
}
const body = (result: { content: { text: string }[] }) =>
  JSON.parse(result.content[0]?.text ?? "{}");

async function client(project = "p-acme") {
  const connector = start();
  await connector.handle("acme-client", rpc(1, "tools/list"));
  connector.allow("acme-client", [
    { name: "abilities", values: ["read", "answer", "talk", "run"], changed: true },
    { name: "grants", values: ["merge", "danger"], changed: true },
  ]);
  connector.tick("acme-client", { project });
  return connector;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-client-"));
  pressed = [];
  open = [card("card-in", "t-in"), card("card-out", "t-out"), card("card-host", undefined)];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("what a client is served", () => {
  it("lists only the five tools, whatever abilities and grants it was allowed first", async () => {
    const connector = await client();
    const listed = JSON.parse(await connector.handle("acme-client", rpc(2, "tools/list")));
    expect(listed.result.tools.map((one: { name: string }) => one.name).sort()).toEqual(
      [...CLIENT_TOOLS].sort(),
    );
    expect(connector.store.views()[0]).toMatchObject({
      abilities: ["read", "answer"],
      grants: [],
      project: "p-acme",
    });
  });

  it("refuses a tool outside the five even when its ability was once ticked", async () => {
    const connector = await client();
    const refused = await call(connector, "tasks", {});
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain("limited to one project");
  });

  it("keeps a client's abilities and grants where they were when Settings ticks another", async () => {
    const connector = await client();
    expect(connector.tick("acme-client", { ability: "talk", on: true })).toBe(false);
    expect(connector.tick("acme-client", { grant: "merge", on: true })).toBe(false);
    expect(connector.store.views()[0]).toMatchObject({ abilities: ["read", "answer"], grants: [] });
  });

  it("reads an edited file's client back with no more than a client holds", async () => {
    const connector = await client();
    const file = join(dir, "connector", "connector.json");
    const kept = JSON.parse(readFileSync(file, "utf8"));
    kept.services[0].abilities = ["read", "answer", "talk", "run"];
    kept.services[0].grants = ["merge"];
    writeFileSync(file, JSON.stringify(kept));
    expect(start().store.views()[0]).toMatchObject({ abilities: ["read", "answer"], grants: [] });
  });
});

describe("what a client reads", () => {
  it("lists the open cards of its project's tasks, with no task id or author", async () => {
    const connector = await client();
    const listed = body(await call(connector, "cards", {}));
    expect(listed.cards).toEqual([
      { id: "card-in", title: "Title of card-in", version: "o1/l1", buttons: ["go", "merge"] },
    ]);
  });

  it("answers a card of another project or of no task as if it were not open", async () => {
    const connector = await client();
    for (const id of ["card-out", "card-host"]) {
      const read = await call(connector, "card", { card: id });
      expect(read.isError).toBe(true);
      expect(read.content[0].text).toBe(`No card ${id}`);
    }
  });

  it("leaves the thread out of an open card even when it asks for it", async () => {
    const connector = await client();
    const read = body(await call(connector, "card", { card: "card-in", thread: true }));
    expect(read.id).toBe("card-in");
    expect(read).not.toHaveProperty("thread");
  });

  it("reads a past card of its project without the task, and hides another project's", async () => {
    const connector = await client();
    const mine = body(await call(connector, "card", { card: "card-old-in" }));
    expect(mine.past).toBe(true);
    expect(mine.card).not.toHaveProperty("taskId");
    expect(mine.card).not.toHaveProperty("author");
    for (const leaked of ["model", "meta", "messages", "risk", "taskKey"])
      expect(mine.card).not.toHaveProperty(leaked);
    expect(mine.card).toMatchObject({ id: "card-old-in", title: "Old", ending: { how: "chose" } });
    const theirs = await call(connector, "card", { card: "card-old-out" });
    expect(theirs.isError).toBe(true);
  });

  // The past list joined the cards tool after the limit did; it holds the same limit.
  it("lists only its project's cards among those closed most recently, with no task or author", async () => {
    const connector = await client();
    const listed = body(await call(connector, "cards", { past: true }));
    expect(listed.past).toEqual([
      {
        id: "card-old-in",
        title: "Old",
        ended: "chose",
        chose: "Go",
        at: "2026-12-13T21:00:00.000Z",
      },
    ]);
  });

  it("reads a picture only under a card of its project that lists it", async () => {
    const connector = await client();
    const bare = await call(connector, "card_media", { kind: "picture", id: PICTURE });
    expect(bare.isError).toBe(true);
    const wrong = await call(connector, "card_media", {
      kind: "picture",
      id: PICTURE,
      card: "card-old-out",
    });
    expect(wrong.isError).toBe(true);
    const right = await call(connector, "card_media", {
      kind: "picture",
      id: PICTURE,
      card: "card-old-in",
    });
    expect(right.isError).toBeUndefined();
    const file = await call(connector, "card_media", { kind: "file", id: "card-out", name: "a" });
    expect(file.isError).toBe(true);
  });
});

describe("what a client presses", () => {
  it("presses a card of its project at once, marked From the client", async () => {
    const connector = await client();
    const result = await call(connector, "choose", {
      card: "card-in",
      version: "o1/l1",
      button: "go",
    });
    expect(result.isError).toBeUndefined();
    expect(pressed).toEqual([{ card: "card-in", action: "go", through: "connector:acme-client" }]);
  });

  it("presses nothing on another project's card, on either press tool", async () => {
    const connector = await client();
    const chose = await call(connector, "choose", {
      card: "card-out",
      version: "o1/l1",
      button: "go",
    });
    const done = await call(connector, "done", { card: "card-out", version: "o1/l1" });
    expect(chose.isError).toBe(true);
    expect(done.isError).toBe(true);
    expect(pressed).toEqual([]);
  });
});

describe("the card gate for a client", () => {
  const record = (projectId: string) => ({ projectId }) as TaskRecord;
  const delivery = { allowanceOffer: () => undefined };
  const go = { id: "go", label: "Go" };
  const press = (project: string | undefined, associated: TaskRecord | undefined, action = go) =>
    asTheConnector(
      "acme-client",
      () => false,
      () =>
        connectorCardGate(
          { id: "card-x", taskId: "t", author: "crewmate" },
          action as never,
          action.id,
          "chrome",
          associated,
          delivery,
        ),
      project,
    );

  it("passes an ordinary choice on a card of its project", () => {
    expect(() => press("p-acme", record("p-acme"))).not.toThrow();
  });

  it("refuses a card of another project and a card with no task", () => {
    expect(() => press("p-acme", record("p-other"))).toThrow(ConnectorOutOfScope);
    expect(() => press("p-acme", undefined)).toThrow(ConnectorOutOfScope);
  });

  it("still refuses a consent on its own project's card, since a client holds none", () => {
    const merge = { id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } };
    expect(() => press("p-acme", record("p-acme"), merge as never)).toThrow(/holds no merge grant/);
  });

  it("leaves a service with no project as it was", () => {
    expect(() => press(undefined, record("p-other"))).not.toThrow();
  });
});

// The resources and their updates joined the connector after the limit did:
// a client reads cards only through its five tools, so no resource, and no
// update about another project's card, reaches it.
describe("resources for a client", () => {
  it("serves it no resources and tells it no update, then tells what it missed once the limit is lifted", async () => {
    const connector = start();
    await connector.handle("acme-client", rpc(1, "tools/list"), { session: SESSION });
    connector.allow("acme-client", [
      { name: "abilities", values: ["read"], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    expect(
      (await ask(connector, "resources/subscribe", { uri: "infinitary://cards" })).result,
    ).toEqual({});
    connector.tick("acme-client", { project: "p-acme" });

    for (const method of ["resources/list", "resources/templates/list"]) {
      const refused = await ask(connector, method);
      expect(refused.error.message).toBe(
        `acme-client is limited to one project, so it reads cards with ${CLIENT_TOOLS.join(", ")} and is served no resources`,
      );
    }
    const read = await ask(connector, "resources/read", { uri: "infinitary://cards" });
    expect(read.error.message).toContain("is served no resources");

    open = open.map((one) => (one.id === "card-out" ? { ...one, title: "Renamed" } : one));
    connector.pushed("inf:cards");
    const listen = (waitMs: number) =>
      connector.listen("acme-client", { session: SESSION, waitMs });
    expect((await listen(1000)).lines).toEqual([]);

    const waiting = listen(3000);
    const lifted = Date.now();
    connector.tick("acme-client", { project: null });
    expect((await waiting).lines).toEqual([
      '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://cards"}}',
    ]);
    expect(Date.now() - lifted).toBeLessThan(1000);
  });
});
