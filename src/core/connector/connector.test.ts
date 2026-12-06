import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES, CONSENT_KINDS } from "@shared/connector";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asTheConnector, throughNow } from "../askedFromTheCommand";
import { Connector } from "./connector";
import { ConnectorGrantRefused } from "./grants";

/**
 * docs/connector.md: the connect flow, the named grants, the stale version and
 * the chat relay, on the real store and tools with the contract's own
 * requests stood in by one table of cards (the launcher's door is proved in
 * the command's journey, `connectorLauncher.test.ts`).
 */

type Pressed = { card: string; action: string; chrome: unknown; through: string | undefined };

let dir: string;
let cards: {
  id: string;
  title: string;
  body: string;
  offerId: string;
  lifecycleId: string;
  status: string;
  actions: {
    id: string;
    label: string;
    danger?: boolean;
    effect?: { kind: string; after?: string };
  }[];
}[];
let pressed: Pressed[];
let replies: unknown[][];
let said: unknown[];
let raised: { id: string }[];

function open(): Connector {
  const connector = new Connector({
    dataDir: dir,
    host: { note: () => ({}) },
    raiseCard: (card) => raised.push(card),
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    switch (channel) {
      case "inf:cards:list":
        return cards;
      case "inf:cards:act": {
        const [card, action, , chrome] = args as [string, string, string, unknown];
        const chosen = cards
          .find((one) => one.id === card)
          ?.actions.find((one) => one.id === action);
        const holds = (await import("../askedFromTheCommand")).connectorNow();
        if (chosen?.effect?.kind === "merge" && holds && !holds.holds("merge"))
          throw new ConnectorGrantRefused(holds.service, "merge", card, action, "Merge");
        pressed.push({ card, action, chrome, through: throughNow() });
        return {};
      }
      case "inf:cards:reply":
        replies.push(args);
        return {};
      case "inf:converse":
        said.push(args[0]);
        return {};
      case "inf:tasks:board":
        return { tasks: [] };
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
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-"));
  raised = [];
  pressed = [];
  replies = [];
  said = [];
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

describe("connecting a service", () => {
  it("refuses its tools until the captain allows it on the card, then lists all 21", async () => {
    const connector = open();
    const refused = JSON.parse(await connector.handle("chatbot", rpc(1, "tools/list")));
    expect(refused.error.message).toContain("waiting for you to allow it");
    expect(raised.map((card) => card.id)).toEqual(["card-connector-chatbot"]);

    connector.allow("chatbot", [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    const listed = JSON.parse(await connector.handle("chatbot", rpc(2, "tools/list")));
    expect(listed.result.tools).toHaveLength(21);
  });

  it("leaves a service the captain answered Not now unconnected", async () => {
    const connector = open();
    await connector.handle("chatbot", rpc(1, "tools/list"));
    connector.decline("chatbot");
    const out = JSON.parse(await connector.handle("chatbot", rpc(2, "tools/list")));
    expect(out.error.message).toContain("was not allowed");
  });

  it("keeps its grants in a file only the owner reads, across a restart", () => {
    const connector = open();
    connector.store.ensure("chatbot", { abilities: [], grants: [] });
    connector.allow("chatbot", [
      { name: "abilities", values: ["read"], changed: true },
      { name: "grants", values: ["merge"], changed: true },
    ]);
    expect(statSync(join(dir, "connector", "connector.json")).mode & 0o777).toBe(0o600);
    expect(open().store.views()).toMatchObject([
      { name: "chatbot", state: "connected", abilities: ["read"], grants: ["merge"] },
    ]);
  });
});

describe("pressing a card", () => {
  async function connected(grants: string[] = []) {
    const connector = open();
    await connector.handle("chatbot", rpc(1, "tools/list"));
    connector.allow("chatbot", [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: grants, changed: true },
    ]);
    return connector;
  }

  it("records the press From the service and carries the answers", async () => {
    const connector = await connected();
    const result = await call(connector, "chatbot", "choose", {
      card: "card-ship",
      version: "o1/l1",
      button: "go",
      answers: [{ name: "where", values: ["staging"] }],
    });
    expect(result.isError).toBeUndefined();
    expect(pressed).toEqual([
      {
        card: "card-ship",
        action: "go",
        chrome: { answers: [{ name: "where", values: ["staging"], changed: true }] },
        through: "connector:chatbot",
      },
    ]);
  });

  it("refuses a press naming a version the card was redrawn from", async () => {
    const connector = await connected();
    const result = await call(connector, "chatbot", "choose", {
      card: "card-ship",
      version: "old/l1",
      button: "go",
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("redrawn");
    expect(pressed).toEqual([]);
  });

  it("presses a consent only on its named grant, and keeps the pick without it", async () => {
    const connector = await connected(["discard"]);
    const refused = await call(connector, "chatbot", "choose", {
      card: "card-ship",
      version: "o1/l1",
      button: "merge",
    });
    expect(refused.isError).toBe(true);
    expect(pressed).toEqual([]);
    expect(connector.store.views()[0]?.picks).toMatchObject([
      { card: "card-ship", action: "merge", kind: "merge" },
    ]);

    const named = await connected(["merge"]);
    expect(
      (
        await call(named, "chatbot", "choose", {
          card: "card-ship",
          version: "o1/l1",
          button: "merge",
        })
      ).isError,
    ).toBeUndefined();
  });

  it("refuses a tool of an ability the captain did not tick", async () => {
    const connector = open();
    await connector.handle("chatbot", rpc(1, "tools/list"));
    connector.allow("chatbot", [
      { name: "abilities", values: ["read"], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    const result = await call(connector, "chatbot", "choose", {
      card: "card-ship",
      version: "o1/l1",
      button: "go",
    });
    expect(result.isError).toBe(true);
    expect(CONSENT_KINDS).toContain("merge");
  });
});

describe("chat channels without threads", () => {
  async function chat() {
    const connector = open();
    await connector.handle("chatbot", rpc(1, "tools/list"));
    connector.allow("chatbot", [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    return connector;
  }
  const text = (result: { content: { text: string }[] }) => result.content[0]?.text ?? "";

  it("sends a card under a tag and presses its button by number on the version sent", async () => {
    const connector = await chat();
    const first = JSON.parse(
      text(await call(connector, "chatbot", "chat_updates", { channel: "room" })),
    );
    expect(first.items.map((item: { tag: string }) => item.tag)).toEqual(["C1"]);
    const pressedIt = await call(connector, "chatbot", "chat_send", {
      channel: "room",
      words: "C1 where 2",
    });
    expect(JSON.parse(text(pressedIt))).toMatchObject({ kept: "where = prod" });
    await call(connector, "chatbot", "chat_send", { channel: "room", words: "C1 1" });
    expect(pressed).toMatchObject([
      {
        card: "card-ship",
        action: "go",
        chrome: { answers: [{ name: "where", values: ["prod"] }] },
      },
    ]);
  });

  it("refuses a press on a card redrawn since its tag and sends it again under the same tag", async () => {
    const connector = await chat();
    await call(connector, "chatbot", "chat_updates", { channel: "room" });
    cards[0] = { ...cards[0]!, offerId: "o2" };
    const result = await call(connector, "chatbot", "chat_send", {
      channel: "room",
      words: "C1 1",
    });
    expect(result.isError).toBe(true);
    expect(pressed).toEqual([]);
    const again = JSON.parse(
      text(await call(connector, "chatbot", "chat_updates", { channel: "room", after: 1 })),
    );
    expect(again.items.map((item: { tag: string }) => item.tag)).toEqual(["C1"]);
  });

  it("writes tagged words in the card's thread and sends untagged words to the first mate", async () => {
    const connector = await chat();
    await call(connector, "chatbot", "chat_updates", { channel: "room" });
    await call(connector, "chatbot", "chat_send", {
      channel: "room",
      words: "C1 hold on, check staging first",
    });
    expect(replies).toEqual([["card-ship", { text: "hold on, check staging first" }]]);
    await call(connector, "chatbot", "chat_send", { channel: "room", words: "what is running?" });
    expect(JSON.stringify(said)).toContain("what is running?");
    expect(JSON.stringify(said)).toContain("C1");
  });

  it("keeps an unread item across a restart and never reuses a tag", async () => {
    const connector = await chat();
    await call(connector, "chatbot", "chat_updates", { channel: "room" });
    connector.heard({ type: "firstmate_reply", text: "Done with that." });
    const reopened = open();
    const items = JSON.parse(
      text(await call(reopened, "chatbot", "chat_updates", { channel: "room", after: 1 })),
    );
    expect(items.items).toMatchObject([
      { tag: "F2", text: expect.stringContaining("Done with that.") },
    ]);
    reopened.heard({ type: "firstmate_reply", text: "Again." });
    const next = JSON.parse(
      text(
        await call(reopened, "chatbot", "chat_updates", { channel: "room", after: items.cursor }),
      ),
    );
    expect(next.items[0].tag).toBe("F3");
  });
});

describe("the actor", () => {
  it("marks work From the service and nothing outside it", () => {
    expect(throughNow()).toBeUndefined();
    expect(
      asTheConnector(
        "chatbot",
        () => false,
        () => throughNow(),
      ),
    ).toBe("connector:chatbot");
  });
});
