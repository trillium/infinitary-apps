import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConnectorAbility } from "@shared/connector";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BATCH_MAX } from "./batchTools";
import { Connector } from "./connector";

/**
 * brain-qbz1z (MCP usage review): one claude.ai conversation read 681 cards
 * one call at a time, and Duet pressed Done 54 times in 8 minutes. The
 * captain: "Add one MCP tool call that reads many cards and one that presses
 * Done on many cards ... behind a setting on by default."
 *
 * The real connector and its kept file; the core's requests are stood in by
 * a table of open notes that note-done moves to the past.
 */

type Note = { id: string; title: string; body: string; offerId: string; lifecycleId: string };

let dir: string;
let asked: { channel: string; args: unknown[] }[];
let open: Note[];
let past: Map<string, { id: string; title: string; body: string }>;

const note = (id: string, offer = "o1"): Note => ({
  id,
  title: `Note ${id}`,
  body: `<p>Words of ${id}</p>`,
  offerId: offer,
  lifecycleId: "l1",
});

function connector(): Connector {
  const made = new Connector({
    dataDir: dir,
    host: { note: () => ({}), holds: () => new Map() },
    raiseCard: () => {},
    reviseCard: () => {},
    withdrawCard: () => {},
  });
  made.bind(async (channel, args) => {
    asked.push({ channel, args });
    if (channel === "inf:cards:list") return open;
    if (channel === "inf:cards:past")
      return past.get(args[0] as string)
        ? {
            ...past.get(args[0] as string),
            actions: [],
            ending: { how: "answered" },
            answers: [],
          }
        : null;
    if (channel === "inf:tasks:board") return { tasks: [] };
    if (channel === "inf:cards:thread") {
      if (args[0] === "b") throw new Error("The thread could not be read");
      return [];
    }
    if (channel === "inf:cards:note-done") {
      const id = args[0] as string;
      if (id === "plain") throw new Error("This card changed before your press went");
      const gone = open.find((one) => one.id === id);
      open = open.filter((one) => one.id !== id);
      if (gone) past.set(id, gone);
      return {};
    }
    throw new Error(`unstood channel ${channel}`);
  });
  return made;
}

const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

async function connected(abilities: ConnectorAbility[] = ["read", "answer"]): Promise<Connector> {
  const made = connector();
  await made.handle("kiosk", rpc(1, "tools/list"));
  made.allow("kiosk", [
    { name: "abilities", values: abilities, changed: true },
    { name: "grants", values: [], changed: true },
  ]);
  return made;
}

type Rows = { cards: Record<string, unknown>[]; refused?: string };

async function call(made: Connector, name: string, args: unknown): Promise<Rows> {
  const out = JSON.parse(
    await made.handle("kiosk", rpc(2, "tools/call", { name, arguments: args })),
  );
  const result = out.result ?? out.error;
  const text = String(result.content?.[0]?.text ?? result.message);
  return result.isError === true || out.error !== undefined
    ? { cards: [], refused: text }
    : (JSON.parse(text) as Rows);
}

const toolNames = async (made: Connector) =>
  (
    JSON.parse(await made.handle("kiosk", rpc(3, "tools/list"))).result.tools as {
      name: string;
    }[]
  ).map((one) => one.name);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-batch-"));
  asked = [];
  open = [note("a"), note("b"), note("c")];
  past = new Map([["old", { id: "old", title: "Old", body: "<p>Closed words</p>" }]]);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("read_cards", () => {
  it("reads open, past and unknown cards in one call, with one read of the open list", async () => {
    const made = await connected();
    const out = await call(made, "read_cards", { cards: ["b", "old", "nope", "a"] });
    expect(out.cards.map((one) => one.id ?? (one.card as { id: string }).id)).toEqual([
      "b",
      "old",
      "nope",
      "a",
    ]);
    expect(out.cards[0]).toMatchObject({ id: "b", version: "o1/l1", words: "Words of b" });
    expect(out.cards[1]).toMatchObject({ past: true, card: { id: "old" } });
    expect(out.cards[2]).toEqual({ id: "nope", error: "No card nope" });
    expect(asked.filter((one) => one.channel === "inf:cards:list")).toHaveLength(1);
  });

  it("answers a failing thread read in that card's row and still reads the others", async () => {
    const made = await connected();
    const out = await call(made, "read_cards", { cards: ["a", "b", "c"], thread: true });
    expect(out.cards.map((one) => one.id)).toEqual(["a", "b", "c"]);
    expect(out.cards[1]).toEqual({ id: "b", error: "The thread could not be read" });
    expect(out.cards[2]).toMatchObject({ thread: [] });
  });

  it("refuses more than the cap in one call, naming it", async () => {
    const made = await connected();
    const many = Array.from({ length: BATCH_MAX + 1 }, (_, i) => `c${i}`);
    const out = await call(made, "read_cards", { cards: many });
    expect(JSON.stringify(out)).toContain(`${BATCH_MAX}`);
    expect(asked).toEqual([]);
  });
});

describe("done_many", () => {
  it("presses Done once on each current note, and answers a stale one with the card as it is", async () => {
    const made = await connected();
    const out = await call(made, "done_many", {
      cards: [
        { card: "a", version: "o1/l1" },
        { card: "b", version: "stale/l1" },
        { card: "ghost", version: "o1/l1" },
        { card: "c", version: "o1/l1", words: "thanks" },
      ],
    });
    expect(out.cards.map((one) => [one.card, one.done])).toEqual([
      ["a", "yes"],
      ["b", "no"],
      ["ghost", "no"],
      ["c", "yes"],
    ]);
    expect(out.cards[1]).toMatchObject({ now: { state: "open", id: "b" } });
    expect(out.cards[2]).toMatchObject({ error: "No open card ghost; cards lists the open ones" });
    const pressed = asked.filter((one) => one.channel === "inf:cards:note-done");
    expect(pressed.map((one) => one.args[0])).toEqual(["a", "c"]);
    expect(pressed[1]?.args[2]).toMatchObject({ answers: [{ written: "thanks" }] });
    expect(open.map((one) => one.id)).toEqual(["b"]);
  });

  it("answers a core error on one card in its own row and still presses the notes after it", async () => {
    open = [note("a"), note("plain"), note("c")];
    const made = await connected();
    const out = await call(made, "done_many", {
      cards: [
        { card: "a", version: "o1/l1" },
        { card: "plain", version: "o1/l1", words: "not a note" },
        { card: "c", version: "o1/l1" },
      ],
    });
    expect(out.cards.map((one) => [one.card, one.done])).toEqual([
      ["a", "yes"],
      ["plain", "no"],
      ["c", "yes"],
    ]);
    expect(out.cards[1]).toMatchObject({ error: "This card changed before your press went" });
    expect(open.map((one) => one.id)).toEqual(["plain"]);
  });

  it("is served only with the answer ability", async () => {
    const made = await connected(["read"]);
    expect(await toolNames(made)).toContain("read_cards");
    expect(await toolNames(made)).not.toContain("done_many");
    expect(
      (await call(made, "done_many", { cards: [{ card: "a", version: "o1/l1" }] })).refused,
    ).toBe("kiosk was not allowed to answer; done_many is in that ability");
  });
});

describe("a program limited to one project", () => {
  it("is served neither batch tool and refused when it calls one", async () => {
    const made = await connected();
    made.tick("kiosk", { project: "p-acme" });
    expect(await toolNames(made)).not.toContain("read_cards");
    expect(await toolNames(made)).not.toContain("done_many");
    expect((await call(made, "read_cards", { cards: ["a"] })).refused).toContain(
      "limited to one project",
    );
    expect(asked).toEqual([]);
  });
});

describe("the batch switch", () => {
  it("is on in a new store and saves nothing while on", async () => {
    const made = await connected();
    expect(made.store.batchOn()).toBe(true);
    expect(await toolNames(made)).toEqual(expect.arrayContaining(["read_cards", "done_many"]));
    expect(readFileSync(join(dir, "connector", "connector.json"), "utf8")).not.toContain(
      "batchOff",
    );
  });

  it("when off, hides both tools, refuses their calls in words naming the setting, and keeps card and done", async () => {
    const made = await connected();
    made.store.setBatchOn(false);
    const names = await toolNames(made);
    expect(names).not.toContain("read_cards");
    expect(names).not.toContain("done_many");
    expect(names).toEqual(expect.arrayContaining(["card", "done"]));
    expect((await call(made, "read_cards", { cards: ["a"] })).refused).toBe(
      "read_cards is switched off in Settings, Integrations, Connected services; use card and done, one card at a time, instead",
    );
    expect(asked).toEqual([]);
    expect(readFileSync(join(dir, "connector", "connector.json"), "utf8")).toContain(
      '"batchOff":true',
    );
    // The switch is kept: a new connector over the same folder reads it off, and on again clears it.
    expect(connector().store.batchOn()).toBe(false);
    made.store.setBatchOn(true);
    expect(connector().store.batchOn()).toBe(true);
  });
});
