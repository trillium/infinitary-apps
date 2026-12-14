import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONNECTOR_ABILITIES } from "@shared/connector";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asTheConnector, throughNow } from "../askedFromTheCommand";
import { Connector } from "./connector";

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
    default?: boolean;
    until?: unknown;
    effect?: { kind: string; after?: string; target?: string };
  }[];
  files?: { id: string; name: string; bytes: number }[];
}[];
let pressed: Pressed[];
let replies: unknown[][];
let said: unknown[];
let raised: { id: string; body?: string }[];
type Turn = {
  you: string;
  words?: string;
  askId?: string;
  reply: { text: string; words?: string } | null;
};
let lastTurn: Turn | null;
let takenBack: unknown[];
let takeBackAnswer: unknown;
let noted: unknown[][];
let sends: number;
let pastCards: {
  id: string;
  body: string;
  files?: unknown[];
  ending?: unknown;
  answers?: unknown[];
}[] = [];
/** What the core does to the stage after a press, as a closing choice or a revision would. */
let afterPress: ((card: string, action: string) => void) | undefined;
let threads: Record<string, { id: number; text: string }[]>;
let board: { id: string; key: string; title: string; status: string; activity: string | null }[];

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
        pressed.push({ card, action, chrome, through: throughNow() });
        afterPress?.(card, action);
        return {};
      }
      case "inf:cards:reply":
        replies.push(args);
        return {};
      case "inf:converse": {
        const turn = args[0] as { text: string; files?: { name: string }[] };
        said.push(turn);
        sends += 1;
        // inf:converse answers only ok; the round it makes shows in last-turn, as in the core.
        // With files, `you` is the words plus an [attached ...] line and `words` is what was typed.
        lastTurn = {
          you: turn.files?.length
            ? `${turn.text}\n[attached ${turn.files.map((one) => one.name).join(", ")}]`
            : turn.text,
          ...(turn.files?.length ? { words: turn.text } : {}),
          askId: `ask-${sends}`,
          reply: { text: "ok", words: "Sounds good." },
        };
        return { ok: true };
      }
      case "inf:conversation:last-turn":
        return lastTurn;
      case "inf:conversation:take-back":
        takenBack.push(args[0]);
        return takeBackAnswer;
      case "inf:cards:past":
        return pastCards.find((one) => one.id === args[0]) ?? null;
      case "inf:cards:note-done":
        noted.push(args);
        return {};
      case "inf:tasks:board":
        return { tasks: board };
      // The record's key index, which here holds the board's tasks.
      case "inf:tasks:keys": {
        const keys = (args[0] as string[]).map((one) => one.toUpperCase());
        return board.filter((one) => keys.includes(one.key.toUpperCase()));
      }
      case "inf:tasks:search":
        return [];
      case "inf:tasks:detail":
        return board.find((one) => one.id === args[0]) ?? null;
      case "inf:cards:thread":
        return { cardId: args[0], messages: threads[args[0] as string] ?? [] };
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
  pastCards = [];
  afterPress = undefined;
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
  pressed = [];
  replies = [];
  said = [];
  lastTurn = null;
  takenBack = [];
  takeBackAnswer = { outcome: "taken-back" };
  noted = [];
  sends = 0;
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
  it("refuses its tools until the captain allows it on the card, then lists all 23", async () => {
    const connector = open();
    const refused = JSON.parse(await connector.handle("chatbot", rpc(1, "tools/list")));
    expect(refused.error.message).toContain("waiting for you to allow it");
    expect(raised.map((card) => card.id)).toEqual(["card-connector-chatbot"]);

    connector.allow("chatbot", [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    const listed = JSON.parse(await connector.handle("chatbot", rpc(2, "tools/list")));
    expect(listed.result.tools).toHaveLength(23);
  });

  it("leaves a service the captain answered Not now unconnected", async () => {
    const connector = open();
    await connector.handle("chatbot", rpc(1, "tools/list"));
    connector.decline("chatbot");
    const out = JSON.parse(await connector.handle("chatbot", rpc(2, "tools/list")));
    expect(out.error.message).toContain("was not allowed");
  });

  it("counts every unread item it drops once, however many overflows it takes", () => {
    const connector = open();
    connector.store.ensure("chatbot", { abilities: [], grants: [] });
    for (let number = 1; number <= 1005; number += 1)
      connector.store.push("chatbot", "room", {
        tag: `F${number}`,
        kind: "F",
        text: `line ${number}`,
      });

    const waiting = connector.store.updates("chatbot", "room", 0, 2000).items;

    expect(waiting).toHaveLength(1001);
    expect(waiting[0]?.text).toContain("5 earlier items were dropped");
    expect(waiting[1]?.text).toBe("line 6");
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
        chrome: {
          answers: [{ name: "where", values: ["staging"], labels: ["staging"], changed: true }],
        },
        through: "connector:chatbot",
      },
    ]);
  });

  it("serves choose again once Settings ticks answer on a connected service, with no new connect card", async () => {
    const connector = await connected();
    const press = () =>
      call(connector, "chatbot", "choose", { card: "card-ship", version: "o1/l1", button: "go" });
    const listed = async () =>
      JSON.parse(await connector.handle("chatbot", rpc(2, "tools/list"))).result.tools.map(
        (one: { name: string }) => one.name,
      );

    connector.tick("chatbot", { ability: "answer", on: false });
    const without = await press();
    expect(without.isError).toBe(true);
    expect(without.content[0].text).toMatch(/answer/i);
    expect(pressed).toEqual([]);
    expect(await listed()).not.toContain("choose");

    connector.tick("chatbot", { ability: "answer", on: true });
    const raisedBefore = raised.length;
    expect(await listed()).toContain("choose");
    const result = await press();
    expect(result.isError).toBeUndefined();
    expect(pressed).toHaveLength(1);
    expect(raised).toHaveLength(raisedBefore);
  });

  it("applies each tick to the lists as they stand, so a second press never undoes the first", async () => {
    const connector = await connected(["merge"]);
    connector.tick("chatbot", { grant: "merge", on: false });
    connector.tick("chatbot", { grant: "discard", on: true });
    expect(connector.store.get("chatbot")?.grants).toEqual(["discard"]);
    connector.tick("chatbot", { grant: "merge", on: true });
    expect(connector.store.get("chatbot")?.grants).toEqual(["merge", "discard"]);
  });

  it("changes nothing on a service that is pending or unknown", async () => {
    const connector = open();
    await connector.handle("chatbot", rpc(1, "tools/list"));
    expect(connector.tick("chatbot", { ability: "answer", on: true })).toBe(false);
    expect(connector.tick("nobody", { ability: "answer", on: true })).toBe(false);
    expect(connector.store.get("chatbot")?.state).toBe("pending");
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
    // The report's ask: "a version conflict if the card changed since it was read", carrying the card as it is now.
    const conflict = JSON.parse(result.content[0].text);
    expect(conflict).toMatchObject({
      conflict: "version",
      read: "old/l1",
      now: { state: "open", id: "card-ship", version: "o1/l1", buttons: ["go", "merge"] },
    });
  });

  it("answers a version conflict carrying how the card ended when it closed since it was read", async () => {
    const connector = await connected();
    cards = [];
    pastCards = [
      {
        id: "card-ship",
        body: "<p>Pick one.</p>",
        ending: { how: "dismissed", at: 1_797_000_000_000, by: "captain" },
        answers: [],
      },
    ];
    const result = await call(connector, "chatbot", "choose", {
      card: "card-ship",
      version: "o1/l1",
      button: "go",
    });
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toMatchObject({
      conflict: "version",
      read: "o1/l1",
      now: { state: "closed", ending: { how: "dismissed", by: "captain" } },
    });
    expect(pressed).toEqual([]);
  });

  // The captain's words: "press a card's button ... and return the new card state".
  it("answers with the card as it stands after a press that redrew it", async () => {
    const connector = await connected();
    afterPress = (card) => {
      const index = cards.findIndex((one) => one.id === card);
      cards[index] = { ...(cards[index] as (typeof cards)[number]), offerId: "o2" };
    };
    const result = await call(connector, "chatbot", "choose", {
      card: "card-ship",
      version: "o1/l1",
      button: "go",
      answers: [{ name: "where", values: ["prod"] }],
    });
    expect(JSON.parse(result.content[0].text)).toMatchObject({
      card: "card-ship",
      pressed: "Go",
      now: { state: "open", version: "o2/l1", buttons: ["go", "merge"] },
    });
  });

  it("answers a Not until press with the closed card, how it ended and when it comes back", async () => {
    const until = { kind: "date", at: "2026-12-14T17:00:00.000Z" };
    cards[0]?.actions.push({ id: "tomorrow", label: "Not until tomorrow", until });
    const connector = await connected();
    afterPress = (card, action) => {
      cards = cards.filter((one) => one.id !== card);
      pastCards.push({
        id: card,
        body: "<p>Pick one.</p>",
        ending: {
          how: "chose",
          at: 1_797_000_000_000,
          actionId: action,
          label: "Not until tomorrow",
          by: "captain",
        },
        answers: [],
      });
    };
    const result = await call(connector, "chatbot", "choose", {
      card: "card-ship",
      version: "o1/l1",
      button: "tomorrow",
    });
    expect(JSON.parse(result.content[0].text).now).toEqual({
      state: "closed",
      ending: { how: "chose", label: "Not until tomorrow", by: "captain" },
      answers: [],
      comes_back: until,
    });
  });

  it("refuses files that would not fit the door's 1 MiB request", async () => {
    const connector = await connected();
    const result = await call(connector, "chatbot", "choose", {
      card: "card-ship",
      version: "o1/l1",
      button: "go",
      files: [
        { name: "a.txt", text: "a".repeat(200_000) },
        { name: "b.txt", text: "b".repeat(200_000) },
      ],
    });
    expect(result.isError).toBe(true);
    expect(pressed).toEqual([]);
  });

  it("refuses pictures that would not fit the door's 1 MiB request", async () => {
    const connector = await connected();
    const result = await call(connector, "chatbot", "choose", {
      card: "card-ship",
      version: "o1/l1",
      button: "go",
      images: [{ mimeType: "image/png", data: "A".repeat(700_000) }],
    });
    expect(result.isError).toBe(true);
    expect(pressed).toEqual([]);
  });

  describe("as the window's footer click sends it", () => {
    // The captain's words: "as the main window does". The window's footer sends every
    // question's answer, holds its default button until every required one has an answer,
    // and sends a skippable question's Default marked skipped (frameFormScript.ts, answerOf).
    const EXPORT_CARD = `<p>The nightly export can write to the new bucket from tonight.</p>
<fieldset><legend>Where should tonight's export go?</legend>
<label><input type="radio" name="target" value="new-bucket" required> The new bucket</label>
<label><input type="radio" name="target" value="old-bucket" required> The old bucket</label>
</fieldset>
<fieldset><legend>Keep a copy in the old bucket for a week?</legend>
<label><input type="radio" name="keep_copy" value="yes" data-inf-recommended> Yes, keep a copy</label>
<label><input type="radio" name="keep_copy" value="no"> No</label>
<label><input type="radio" name="keep_copy" value="other" data-inf-write-in> Something else</label>
</fieldset>
<label>Run name <input type="text" name="run_name" value="nightly-export"></label>
<input type="hidden" name="plan" value="export-v2">`;

    beforeEach(() => {
      cards = [
        {
          id: "card-export",
          title: "Start tonight's export?",
          body: EXPORT_CARD,
          offerId: "o1",
          lifecycleId: "l1",
          status: "ready",
          actions: [
            { id: "later", label: "Not tonight" },
            { id: "start", label: "Start the export", default: true },
          ],
        },
      ];
    });

    it("holds the default button until the required question has an answer, and presses another without it", async () => {
      const connector = await connected();
      const held = await call(connector, "chatbot", "choose", {
        card: "card-export",
        version: "o1/l1",
        button: "start",
      });
      expect(held.isError).toBe(true);
      expect(held.content[0].text).toContain("target");
      expect(pressed).toEqual([]);

      const later = await call(connector, "chatbot", "choose", {
        card: "card-export",
        version: "o1/l1",
        button: "later",
      });
      expect(later.isError).toBeUndefined();
      expect(pressed.map((one) => one.action)).toEqual(["later"]);
    });

    it("sends each question the program left out as the window sends it untouched", async () => {
      const connector = await connected();
      await call(connector, "chatbot", "choose", {
        card: "card-export",
        version: "o1/l1",
        button: "start",
        answers: [{ name: "target", values: ["new-bucket"] }],
        words: "Watch the first run.",
      });
      expect(pressed[0]?.chrome).toEqual({
        answers: [
          { name: "target", values: ["new-bucket"], labels: ["The new bucket"], changed: true },
          {
            name: "keep_copy",
            values: ["yes"],
            labels: ["Yes, keep a copy"],
            changed: false,
            skipped: true,
          },
          { name: "run_name", values: ["nightly-export"], changed: false },
          { name: "plan", values: ["export-v2"], changed: false },
          { name: "anything_else", values: [], changed: true, written: "Watch the first run." },
        ],
      });
    });

    it("refuses an answer the window could not send", async () => {
      const connector = await connected();
      const unoffered = await call(connector, "chatbot", "choose", {
        card: "card-export",
        version: "o1/l1",
        button: "start",
        answers: [{ name: "target", values: ["archive"] }],
      });
      const written = await call(connector, "chatbot", "choose", {
        card: "card-export",
        version: "o1/l1",
        button: "start",
        answers: [{ name: "target", values: [], written: "the archive" }],
      });
      expect(unoffered.content[0].text).toContain("archive is not an option of target");
      expect(written.content[0].text).toContain("target has no Something else row");
      expect(pressed).toEqual([]);
    });

    it("sends blank written words as none, trims written words and refuses words past what a Something else row holds", async () => {
      cards[0] = {
        ...(cards[0] as (typeof cards)[number]),
        body: `<fieldset><legend>Which bucket?</legend>
<label><input type="radio" name="bucket" value="new" required> The new bucket</label>
<label><input type="radio" name="bucket" value="other" required data-inf-write-in> Something else</label>
</fieldset>`,
      };
      const connector = await connected();
      const press = (written: string) =>
        call(connector, "chatbot", "choose", {
          card: "card-export",
          version: "o1/l1",
          button: "start",
          answers: [{ name: "bucket", values: [], written }],
        });
      const blank = await press("   ");
      expect(blank.content[0].text).toContain("waits for an answer to bucket");
      // The window's Something else field holds 500 characters (CARD_WRITTEN_MAX, frameFormScript.ts).
      const long = await press("x".repeat(501));
      expect(long.content[0].text).toContain("run past 500 characters");
      expect(pressed).toEqual([]);

      await press("  the archive bucket  ");
      expect(pressed[0]?.chrome).toEqual({
        answers: [{ name: "bucket", values: [], changed: true, written: "the archive bucket" }],
      });
    });

    it("takes one value on a single select or a text field, and marks a multiple select multiple", async () => {
      cards[0] = {
        ...(cards[0] as (typeof cards)[number]),
        body: `<label>Region <select name="region"><option value="">Choose</option><option value="eu">Europe</option><option value="us">United States</option></select></label>
<label>Teams <select name="teams" multiple><option value="web">Web</option><option value="data">Data</option></select></label>
<label>Run name <input type="text" name="run_name"></label>`,
      };
      const connector = await connected();
      const press = (name: string, values: string[]) =>
        call(connector, "chatbot", "choose", {
          card: "card-export",
          version: "o1/l1",
          button: "later",
          answers: [{ name, values }],
        });
      expect((await press("region", ["eu", "us"])).content[0].text).toContain(
        "region takes one value",
      );
      expect((await press("run_name", ["a", "b"])).content[0].text).toContain(
        "run_name takes one value",
      );
      expect(pressed).toEqual([]);
      expect((await press("teams", ["web", "data"])).isError).toBeUndefined();

      const read = JSON.parse(
        (await call(connector, "chatbot", "card", { card: "card-export" })).content[0].text,
      );
      expect(
        read.questions.map((one: { name: string; multiple?: true }) => [one.name, one.multiple]),
      ).toEqual([
        ["region", undefined],
        ["teams", true],
        ["run_name", undefined],
      ]);
    });

    it("lists each question's recommended and prefilled answers, and marks a button only the window presses", async () => {
      cards[0]?.actions.push({
        id: "settings",
        label: "Open Settings",
        effect: { kind: "open", target: "settings" },
      });
      const connector = await connected();
      const read = JSON.parse(
        (await call(connector, "chatbot", "card", { card: "card-export" })).content[0].text,
      );
      expect(read.questions).toEqual([
        {
          name: "target",
          kind: "radio",
          options: ["new-bucket", "old-bucket"],
          writeIn: false,
          required: true,
        },
        {
          name: "keep_copy",
          kind: "radio",
          options: ["yes", "no"],
          writeIn: true,
          required: false,
          recommended: ["yes"],
        },
        {
          name: "run_name",
          kind: "text",
          options: [],
          writeIn: false,
          required: false,
          prefilled: ["nightly-export"],
        },
      ]);
      expect(
        read.actions.map((one: { id: string; window_only?: true }) => one.window_only),
      ).toEqual([undefined, undefined, true]);
    });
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
    expect(result.content[0].text).toContain("was not allowed to answer");
    expect(pressed).toEqual([]);
  });
});

// The report's ask: "If a gap is intentional, the tool descriptions should say which choices are held back and why."
describe("what the tool descriptions tell a program", () => {
  async function listed(service: string, abilities: string[], grants: string[]) {
    const connector = open();
    await connector.handle(service, rpc(1, "tools/list"));
    connector.allow(service, [
      { name: "abilities", values: abilities, changed: true },
      { name: "grants", values: grants, changed: true },
    ]);
    const tools = JSON.parse(await connector.handle(service, rpc(2, "tools/list"))).result
      .tools as { name: string; description: string }[];
    return new Map(tools.map((tool) => [tool.name, tool.description]));
  }

  it("tells a program not allowed to answer why it has no choose, and names none", async () => {
    const tools = await listed("reader", ["read", "talk"], []);
    expect(tools.has("choose")).toBe(false);
    expect(tools.get("card")).toContain("the captain did not allow it to answer cards");
    expect(tools.get("card")).not.toContain("before choose");
    expect(tools.get("talk_to_first_mate")).toContain("presses no button");
    expect(tools.get("chat_send")).toContain("which this program may not do");
  });

  it("names the grants a program holds and the consents it would be refused", async () => {
    const tools = await listed("presser", [...CONNECTOR_ABILITIES], ["merge"]);
    const choose = tools.get("choose") ?? "";
    expect(choose).toContain("this program holds merge,");
    expect(choose).toContain("discard (dropping a change unmerged)");
    expect(choose).not.toContain("merge (a Merge)");
    expect(choose).toContain("window_only");
    expect(tools.get("card")).toContain("before choose");
  });
});

// Source: the goal of FORK-458, that answers on a reply reach the card's author as the window's
// reply does, or the reply stops offering them and says why; a program the captain did not allow
// to answer cards takes the second way.
describe("replying under a card", () => {
  type Listed = { name: string; description: string; inputSchema: { properties?: object } };

  async function allowed(abilities: string[]) {
    const connector = open();
    await connector.handle("chatbot", rpc(1, "tools/list"));
    connector.allow("chatbot", [
      { name: "abilities", values: abilities, changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    return connector;
  }

  it("tells a program not allowed to answer cards why its reply takes no answers, refuses them and still sends its words", async () => {
    const connector = await allowed(["read", "talk"]);
    const tools = JSON.parse(await connector.handle("chatbot", rpc(2, "tools/list"))).result
      .tools as Listed[];

    const refused = await call(connector, "chatbot", "reply", {
      card: "card-ship",
      words: "prod, after the backup",
      answers: [{ name: "where", values: ["prod"] }],
    });
    const words = await call(connector, "chatbot", "reply", {
      card: "card-ship",
      words: "wait, staging",
    });

    const reply = tools.find((tool) => tool.name === "reply");
    expect(reply?.description).toContain("This program may not send answers with a reply");
    expect(Object.keys(reply?.inputSchema.properties ?? {})).toEqual(["card", "words", "files"]);
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain("chatbot was not allowed to answer cards");
    expect(words.isError).toBeUndefined();
    expect(replies).toEqual([["card-ship", { text: "wait, staging" }]]);
  });

  it("offers answers on reply to a program allowed to answer cards, and refuses what the window's reply cannot send", async () => {
    const connector = await allowed([...CONNECTOR_ABILITIES]);
    const tools = JSON.parse(await connector.handle("chatbot", rpc(2, "tools/list"))).result
      .tools as Listed[];

    const field = await call(connector, "chatbot", "reply", {
      card: "card-ship",
      words: "prod",
      answers: [{ name: "anything_else", values: [], written: "prod" }],
    });
    const unoffered = await call(connector, "chatbot", "reply", {
      card: "card-ship",
      words: "somewhere new",
      answers: [{ name: "where", values: ["archive"] }],
    });

    expect(
      Object.keys(tools.find((tool) => tool.name === "reply")?.inputSchema.properties ?? {}),
    ).toEqual(["card", "words", "answers", "files"]);
    expect(field.isError).toBe(true);
    expect(field.content[0].text).toContain("anything_else is the card's own field");
    expect(unoffered.isError).toBe(true);
    expect(unoffered.content[0].text).toContain("archive is not an option of where");
    expect(replies).toEqual([]);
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

  it("refuses a talk-only service's press and answer by number, and sends its words to the thread", async () => {
    const connector = open();
    await connector.handle("chatbot", rpc(1, "tools/list"));
    connector.allow("chatbot", [
      { name: "abilities", values: ["talk"], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    await call(connector, "chatbot", "chat_updates", { channel: "room" });

    const button = await call(connector, "chatbot", "chat_send", {
      channel: "room",
      words: "C1 1",
    });
    const answer = await call(connector, "chatbot", "chat_send", {
      channel: "room",
      words: "C1 where 2",
    });
    await call(connector, "chatbot", "chat_send", { channel: "room", words: "C1 wait, staging" });

    expect([button.isError, answer.isError]).toEqual([true, true]);
    expect(pressed).toEqual([]);
    expect(replies).toEqual([["card-ship", { text: "wait, staging" }]]);
  });

  it("numbers only the options a press accepts, never a Something else row", async () => {
    cards[0] = {
      ...(cards[0] as (typeof cards)[number]),
      body: `<fieldset><legend>Where should it go?</legend>
<label><input type="radio" name="where" value="staging"> staging</label>
<label><input type="radio" name="where" value="prod"> prod</label>
<label><input type="radio" name="where" value="other" data-inf-write-in> Something else</label>
</fieldset>`,
    };
    const connector = await chat();
    const first = JSON.parse(
      text(await call(connector, "chatbot", "chat_updates", { channel: "room" })),
    );
    expect(first.items[0].text).toMatch(/Questions: where: 1 staging, 2 prod$/);
    const third = await call(connector, "chatbot", "chat_send", {
      channel: "room",
      words: "C1 where 3",
    });
    expect(third.content[0].text).toContain("where has no option 3");
    await call(connector, "chatbot", "chat_send", { channel: "room", words: "C1 where 2" });
    await call(connector, "chatbot", "chat_send", { channel: "room", words: "C1 1" });
    expect(pressed).toMatchObject([{ chrome: { answers: [{ name: "where", values: ["prod"] }] } }]);
  });

  it("asks only for the questions a card marks required before a button press", async () => {
    cards[0] = {
      ...cards[0]!,
      body: '<fieldset><label><input type="radio" name="where" value="staging" required> staging</label><label><input type="radio" name="where" value="prod"> prod</label></fieldset><label><input type="checkbox" name="notify" value="yes"> tell me</label>',
    };
    const connector = await chat();
    await call(connector, "chatbot", "chat_updates", { channel: "room" });

    const early = await call(connector, "chatbot", "chat_send", { channel: "room", words: "C1 1" });
    expect(early.isError).toBe(true);
    expect(early.content[0].text).toContain("where");
    expect(early.content[0].text).not.toContain("notify");
    await call(connector, "chatbot", "chat_send", { channel: "room", words: "C1 where 1" });
    await call(connector, "chatbot", "chat_send", { channel: "room", words: "C1 1" });
    expect(pressed).toHaveLength(1);
  });

  it("tells only a connected, unpaused service allowed to talk what the first mate said", async () => {
    const talker = await chat();
    await call(talker, "chatbot", "chat_updates", { channel: "room" });
    talker.allow("quiet", []);
    await talker.handle("quiet", rpc(1, "tools/list"));
    talker.allow("quiet", [
      { name: "abilities", values: ["read"], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    await call(talker, "quiet", "chat_updates", { channel: "room" }).catch(() => {});
    talker.store.openChannel("quiet", "room");
    talker.pause("chatbot", true);

    talker.heard({ type: "firstmate_reply", text: "Hello." });

    expect(talker.store.updates("chatbot", "room", 1, 10).items).toEqual([]);
    expect(talker.store.updates("quiet", "room", 0, 10).items).toEqual([]);
  });

  it("lists the first mate's reply as an F item, and a reply by tag goes to the first mate's line", async () => {
    const connector = await chat();
    await call(connector, "chatbot", "chat_updates", { channel: "room" });
    connector.heard({ type: "firstmate_reply", text: "Shipped.", words: "Shipped." });
    const second = JSON.parse(
      text(await call(connector, "chatbot", "chat_updates", { channel: "room", after: 1 })),
    );
    expect(second.items).toMatchObject([{ tag: "F2", text: expect.stringContaining("Shipped.") }]);
    await call(connector, "chatbot", "chat_send", { channel: "room", words: "F2 great, thanks" });
    expect(said).toMatchObject([{ text: expect.stringContaining("great, thanks") }]);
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

describe("talking to the first mate", () => {
  async function talker() {
    const connector = open();
    await connector.handle("talker", rpc(1, "tools/list"));
    connector.allow("talker", [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    return connector;
  }
  const text = (result: { content: { text: string }[] }) =>
    JSON.parse(result.content[0]?.text ?? "null");

  it("gives the id of the message it sent, and take_back names that id", async () => {
    const connector = await talker();
    const sent = text(
      await call(connector, "talker", "talk_to_first_mate", { words: "hello", wait_seconds: 0 }),
    );
    expect(sent.message).toBe("ask-1");
    await call(connector, "talker", "take_back", { message: sent.message });
    expect(takenBack).toEqual([{ askId: "ask-1" }]);
  });

  it("passes the host's refusal of a message it can no longer take back, whole", async () => {
    const connector = await talker();
    takeBackAnswer = { outcome: "refused", reason: "past-window" };
    const result = text(await call(connector, "talker", "take_back", { message: "ask-9" }));
    expect(takenBack).toEqual([{ askId: "ask-9" }]);
    expect(result).toEqual({ outcome: "refused", reason: "past-window" });
  });

  it("finds the reply to words sent with a file, whose round shows the words plus the attached line", async () => {
    const connector = await talker();
    const sent = text(
      await call(connector, "talker", "talk_to_first_mate", {
        words: "look at this",
        files: [{ name: "notes.txt", text: "hello" }],
        wait_seconds: 0,
      }),
    );
    expect(sent.reply).toBe("Sounds good.");
    expect(sent.message).toBe("ask-1");
  });

  it("does not take an earlier round with the same words for its own", async () => {
    const connector = await talker();
    lastTurn = { you: "hello", askId: "ask-0", reply: { text: "old", words: "An old answer." } };
    // The stub's converse would replace the round, so the send is stood in by one that leaves it.
    const keep = lastTurn;
    const dispatch = (connector as unknown as { tools: { host: { dispatch: unknown } } }).tools
      .host;
    const before = dispatch.dispatch as (channel: string, args: unknown[]) => Promise<unknown>;
    dispatch.dispatch = async (channel: string, args: unknown[]) => {
      const out = await before(channel, args);
      if (channel === "inf:converse") lastTurn = keep;
      return out;
    };
    const sent = text(
      await call(connector, "talker", "talk_to_first_mate", { words: "hello", wait_seconds: 0 }),
    );
    expect(sent.reply).toBe("none yet after 0 s");
    expect(sent.message).toBeUndefined();
  });
});

describe("a note's Done with files and pictures", () => {
  it("hands the note's own button the field's words, files and pictures", async () => {
    const connector = open();
    await connector.handle("chatbot", rpc(1, "tools/list"));
    connector.allow("chatbot", [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    const file = { name: "notes.txt", text: "kept" };
    const image = { mimeType: "image/png", data: "iVBORw0KGgo=", name: "shot.png" };
    const result = await call(connector, "chatbot", "done", {
      card: "card-ship",
      version: "o1/l1",
      words: "thanks",
      files: [file],
      images: [image],
    });
    expect(result.isError).toBeUndefined();
    expect(noted).toEqual([
      [
        "card-ship",
        expect.objectContaining({ offerId: "o1", lifecycleId: "l1" }),
        {
          answers: [{ name: "anything_else", values: [], changed: true, written: "thanks" }],
          files: [file],
          images: [image],
        },
      ],
    ]);
  });
});

describe("the card tool's media and the channel cap", () => {
  it("lists a past card's pictures and demos by the names card_media reads, as it does a live card's", async () => {
    const connector = open();
    await connector.handle("seer", rpc(1, "tools/list"));
    connector.allow("seer", [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    const picture = `task1-${"c".repeat(32)}.png`;
    const demo = `task1-${"d".repeat(32)}.mp4`;
    pastCards = [
      {
        id: "card-ended",
        body: `<p>Done</p><img src="app://images/${picture}"><figure data-inf-demo="app://media/${demo}"></figure>`,
      },
    ];
    const read = JSON.parse(
      (await call(connector, "seer", "card", { card: "card-ended" })).content[0].text,
    );
    expect(read.past).toBe(true);
    expect(read.pictures).toEqual([picture]);
    expect(read.demos).toEqual([demo]);
  });

  it("lists the pictures, demos and files a card carries by the names card_media reads", async () => {
    const connector = open();
    await connector.handle("seer", rpc(1, "tools/list"));
    connector.allow("seer", [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    const picture = `task1-${"a".repeat(32)}.png`;
    const demo = `task1-${"b".repeat(32)}.mp4`;
    cards.push({
      id: "card-media",
      title: "Look",
      body: `<p>See</p><img src="app://images/${picture}"><figure data-inf-demo="app://media/${demo}"></figure>`,
      offerId: "o2",
      lifecycleId: "l2",
      status: "ready",
      actions: [],
      files: [{ id: "f".repeat(32), name: "report.txt", bytes: 12 }],
    } as never);
    const read = JSON.parse(
      (await call(connector, "seer", "card", { card: "card-media" })).content[0].text,
    );
    expect(read.pictures).toEqual([picture]);
    expect(read.demos).toEqual([demo]);
    expect(read.files).toEqual([{ id: "f".repeat(32), name: "report.txt", bytes: 12 }]);
  });

  it("keeps 32 channels a service, dropping the one read least recently and saying so", async () => {
    const connector = open();
    await connector.handle("many", rpc(1, "tools/list"));
    connector.allow("many", [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: [], changed: true },
    ]);
    for (let n = 1; n <= 33; n++)
      await call(connector, "many", "chat_updates", { channel: `room-${n}` });
    expect(connector.store.channelNames("many")).toHaveLength(32);
    expect(connector.store.channelNames("many")).not.toContain("room-1");
    const newest = JSON.parse(
      (await call(connector, "many", "chat_updates", { channel: "room-33" })).content[0].text,
    );
    expect(newest.items[0].text).toContain("room-1 was dropped");
  });
});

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
    expect(pressed.map((one) => one.action)).toEqual(["merge"]);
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
      "--grants takes merge, discard, request_write, allows, validation, required_action, browser, integration, danger; deploy is not one of them",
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
    cards.push({ ...cards[0], id: "card-new", title: "A new one" } as (typeof cards)[number]);
    cards[0] = { ...cards[0], title: "Ship it now?" } as (typeof cards)[number];
    connector.pushed("inf:cards");
    expect((await listen(5000)).lines).toEqual([
      '{"jsonrpc":"2.0","method":"notifications/resources/updated","params":{"uri":"infinitary://cards"}}',
    ]);
  });

  // The review of the resource watch: a service paused in Settings hears
  // nothing, and once resumed it must hear what changed meanwhile, or it keeps
  // what it read before the pause.
  it("tells a resumed service each subscribed resource that changed while it was paused", async () => {
    const connector = await reader();
    const listen = (waitMs: number) => connector.listen("reader", { session, waitMs });
    await ask(connector, "resources/subscribe", { uri: "infinitary://cards" });
    await ask(connector, "resources/subscribe", { uri: "infinitary://card/card-ship" });

    connector.pause("reader", true);
    cards[0] = { ...cards[0], title: "Ship it now?" } as (typeof cards)[number];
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
    cards[0] = { ...cards[0], title: "Ship it now?" } as (typeof cards)[number];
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
    cards[0] = { ...cards[0], title: "Ship it now?" } as (typeof cards)[number];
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

describe("what initialize and ping do", () => {
  it("answer without raising the connect card, which waits for tools/list or tools/call", async () => {
    const connector = open();
    const init = JSON.parse(await connector.handle("quiet", rpc(1, "initialize")));
    const pong = JSON.parse(await connector.handle("quiet", rpc(2, "ping")));
    expect(init.result.serverInfo).toBeDefined();
    expect(pong.result).toEqual({});
    expect(raised).toEqual([]);
    await connector.handle("quiet", rpc(3, "tools/list"));
    expect(raised.map((card) => card.id)).toEqual(["card-connector-quiet"]);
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
