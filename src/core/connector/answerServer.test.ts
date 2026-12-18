import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cardTableRecord } from "../../../tests/helpers/connectorRecord";
import { throughNow } from "../askedFromTheCommand";
import type { TaskRecord } from "../storage/taskRecords";
import { cardHolds, connectorCardGate } from "./cardGate";
import { Connector } from "./connector";
import { ConnectorAnswers } from "./homeAnswers";

/**
 * FORK-425, piece 2: a client the captain limited to one project answers that
 * project's open cards from a private page, through its own key. The real
 * store, tools and listener run over a real socket; the contract's own
 * requests are stood in by one table of cards and one board.
 */

const PICTURE = "task-in-0123456789abcdef0123456789abcdef.png";
const QUESTION =
  '<fieldset><legend>Which one?</legend><label><input type="radio" name="pick" value="a"> Option A</label><label><input type="radio" name="pick" value="b" data-inf-recommended> Option B</label></fieldset>';
const card = (id: string, taskId: string | undefined, body = "<p>Words.</p>") => ({
  id,
  title: `Title of ${id}`,
  body,
  author: "crewmate",
  ...(taskId ? { taskId } : {}),
  offerId: "o1",
  lifecycleId: "l1",
  status: "ready",
  actions: [
    { id: "go", label: "Go", default: true },
    { id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } },
    { id: "set", label: "Set up", effect: { kind: "host", op: "connector-allow", arg: "x" } },
    { id: "keep", label: "Save", effect: { kind: "host", op: "secrets-keep", arg: "x" } },
  ],
});

const board = {
  tasks: [
    { id: "t-in", key: "ACME-1", projectId: "p-acme", title: "In", status: "active" },
    { id: "t-out", key: "OTHER-1", projectId: "p-other", title: "Out", status: "active" },
  ],
};
const record = cardTableRecord(
  () => open,
  (id) => board.tasks.find((one) => one.id === id) as Partial<TaskRecord> | undefined,
);
const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

let dir: string;
let open: ReturnType<typeof card>[];
let acts: { card: string; action: string; chrome: unknown; through: string | undefined }[];
let connector: Connector;
let answers: ConnectorAnswers;
let base: string;

async function link(): Promise<string> {
  const address = await answers.link("acme-client", "make");
  if (!address) throw new Error("no address");
  return address;
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-answers-"));
  acts = [];
  open = [
    card(
      "card-in",
      "t-in",
      `<p>Pick for Acme <img src="app-frame://images/${PICTURE}"></p>${QUESTION}`,
    ),
    card("card-out", "t-out"),
    card("card-host", undefined),
  ];
  connector = new Connector({
    dataDir: dir,
    host: { note: () => ({}), holds: (card) => cardHolds(record, card) },
    raiseCard: () => {},
    reviseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    switch (channel) {
      case "inf:cards:list":
        return open;
      case "inf:tasks:board":
        return board;
      case "inf:cards:act": {
        // The window's own gate runs inside the real act; the same gate runs here.
        const shown = open.find((one) => one.id === args[0]);
        connectorCardGate(
          record,
          {
            id: args[0] as string,
            ...(shown?.taskId ? { taskId: shown.taskId } : {}),
            author: "crewmate",
          } as Card,
          shown?.actions.find((one) => one.id === args[1]) as never,
          "chrome",
          {
            projectId: board.tasks.find((one) => one.id === shown?.taskId)?.projectId,
          } as TaskRecord,
        );
        acts.push({
          card: args[0] as string,
          action: args[1] as string,
          chrome: args[3],
          through: throughNow(),
        });
        return {};
      }
      case "inf:cards:picture":
        return { contentType: "image/png", data: Buffer.from("pixels").toString("base64") };
      default:
        throw new Error(`unstood channel ${channel}`);
    }
  });
  await connector.handle("acme-client", rpc(1, "tools/list"));
  connector.allow("acme-client", []);
  connector.tick("acme-client", { project: "p-acme" });
  answers = new ConnectorAnswers(connector.store, { tools: connector.tools, style: () => "" }, 0);
  const address = await answers.link("acme-client", "make");
  base = new URL(address ?? "").origin;
});
afterEach(() => {
  answers.server.close();
  rmSync(dir, { recursive: true, force: true });
});

const form = (fields: Record<string, string | string[]>) => {
  const out = new URLSearchParams();
  for (const [name, value] of Object.entries(fields))
    for (const one of Array.isArray(value) ? value : [value]) out.append(name, one);
  return {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: out.toString(),
  };
};

describe("who the page answers", () => {
  it("answers one 404 to every key that is not a connected client's, and the page to the key it made", async () => {
    const good = await link();
    const first = good;
    // A replaced key: one key per client.
    const second = await link();
    expect(second).not.toBe(first);
    const missing = new Set<string>();
    for (const url of [
      first,
      `${base}/a/${"A".repeat(43)}/`,
      `${base}/a/short/`,
      `${base}/a/${"A".repeat(43)}/c/card-in`,
      `${base}/b/`,
    ]) {
      const answer = await fetch(url);
      expect(answer.status).toBe(404);
      missing.add(await answer.text());
    }
    expect(missing.size).toBe(1);
    expect((await fetch(second)).status).toBe(200);
  });

  it("answers 404 once the key is ended, the client paused or its limit lifted", async () => {
    const good = await link();
    connector.pause("acme-client", true);
    expect((await fetch(good)).status).toBe(404);
    connector.pause("acme-client", false);
    expect((await fetch(good)).status).toBe(200);
    connector.tick("acme-client", { project: null });
    expect((await fetch(good)).status).toBe(404);
    connector.tick("acme-client", { project: "p-acme" });
    expect((await fetch(good)).status).toBe(404);
    await link();
    await answers.link("acme-client", "remove");
    // With no key left to open it, the listener stops answering at all.
    expect(connector.store.hasAnswerKeys()).toBe(false);
    expect(answers.server.port).toBeUndefined();
  });
});

describe("what the page shows", () => {
  it("lists the project's open cards and no other, and opens none outside it", async () => {
    const good = await link();
    const index = await (await fetch(good)).text();
    expect(index).toContain("Title of card-in");
    expect(index).not.toContain("card-out");
    expect(index).not.toContain("card-host");
    expect((await fetch(`${good}c/card-in`)).status).toBe(200);
    for (const id of ["card-out", "card-host", "card-missing"])
      expect((await fetch(`${good}c/${id}`)).status).toBe(404);
  });

  it("titles each form question with the card's own words, not its control name", async () => {
    // FORK-474, PERS-25's live check: a help-wanted card showed "lead" and "note".
    // A lone field's own label wins over its fieldset's legend, and a label wrapping a
    // select or textarea gives its words without the options or prefilled text.
    open[0] = card(
      "card-in",
      "t-in",
      '<fieldset><legend>Lead request</legend><label><input type="radio" name="lead" value="yes"> Yes</label></fieldset><label for="note">Anything to change on the poster?</label><textarea id="note" name="note"></textarea>' +
        '<fieldset><legend>Your details</legend><label>Full name <input name="who"></label><label>Which size? <select name="size"><option value="">Choose</option><option>Small</option><option>Large</option></select></label></fieldset>',
    );
    const html = await (await fetch(`${await link()}c/card-in`)).text();
    const form = html.slice(html.indexOf("<form"));
    for (const title of [
      "Lead request",
      "Anything to change on the poster?",
      "Full name",
      "Which size?",
    ])
      expect(form).toContain(`<legend>${title}</legend>`);
    for (const wrong of ["lead", "note", "Your details", "Which size? Choose Small Large"])
      expect(form).not.toContain(`<legend>${wrong}</legend>`);
    // The frame hides the card's own legend and for-bound labels so each title shows once.
    const frame = /<iframe[^>]*>/.exec(html)?.[0] ?? "";
    expect(frame).toContain("&gt; legend { display: none !important; }");
    expect(frame).toContain("[for]");
  });

  it("draws the body in a frame that runs nothing, with the card's typed question and buttons beside it", async () => {
    const good = await link();
    const response = await fetch(`${good}c/card-in`);
    const html = await response.text();
    expect(response.headers.get("content-security-policy")).toMatch(/script-src 'sha256-[^']+'/);
    expect(response.headers.get("content-security-policy")).not.toContain("unsafe-eval");
    const frame = /<iframe[^>]*>/.exec(html)?.[0] ?? "";
    expect(frame).toContain("srcdoc=");
    expect(frame).not.toContain("allow-scripts");
    expect(html).toContain("default-src &#39;none&#39;");
    // The body's picture points at the page's own picture address; the typed controls are the page's.
    expect(html).toContain(`../p/card-in/${PICTURE}`);
    expect(html).toContain('name="q:pick"');
    expect(html).toContain("Option A");
    expect(html).toContain(
      '<button type="submit" name="button" value="go" class="default">Go</button>',
    );
    // A button that needs a person at the computer, or that asks a consent a client never holds, is drawn and cannot be pressed.
    expect(html).toMatch(/value="keep"[^>]*disabled/);
    expect(html).toMatch(/value="set"[^>]*disabled/);
    expect(html).toMatch(/value="merge"[^>]*disabled/);
    expect(html).not.toMatch(/value="go"[^>]*disabled/);
  });

  it("names no task, key, author or model, and the page's address is its only key", async () => {
    const good = await link();
    const html = await (await fetch(`${good}c/card-in`)).text();
    for (const secret of ["t-in", "ACME-1", "crewmate", "p-acme"])
      expect(html).not.toContain(secret);
    expect(html).not.toMatch(/\/a\/[A-Za-z0-9_-]{43}/);
  });

  it("serves a picture only when the card's body names it", async () => {
    const good = await link();
    const bytes = await fetch(`${good}p/card-in/${PICTURE}`);
    expect(bytes.status).toBe(200);
    expect(bytes.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await bytes.arrayBuffer()).toString()).toBe("pixels");
    const other = "task-in-fedcba9876543210fedcba9876543210.png";
    expect((await fetch(`${good}p/card-in/${other}`)).status).toBe(404);
    expect((await fetch(`${good}p/card-out/${PICTURE}`)).status).toBe(404);
  });
});

describe("what a press does", () => {
  it("presses at once as the client's service, with the answers it gave, and says so", async () => {
    const good = await link();
    const response = await fetch(
      `${good}c/card-in`,
      form({ version: "o1/l1", button: "go", "q:pick": "a", words: "Looks right" }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Sent: Go.");
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({
      card: "card-in",
      action: "go",
      through: "connector:acme-client",
    });
    expect(JSON.stringify(acts[0]?.chrome)).toContain('"values":["a"]');
    expect(JSON.stringify(acts[0]?.chrome)).toContain("Looks right");
  });

  it("lets words written beside a picked option replace the pick on a one-value question", async () => {
    open[0] = card(
      "card-in",
      "t-in",
      '<fieldset><legend>Which one?</legend><label><input type="radio" name="pick" value="a"> A</label><label><input type="radio" name="pick" value="other" data-inf-write-in> Something else</label></fieldset>',
    );
    const good = await link();
    const response = await fetch(
      `${good}c/card-in`,
      form({ version: "o1/l1", button: "go", "q:pick": "a", "w:pick": "Mine" }),
    );
    expect(response.status).toBe(200);
    expect(JSON.stringify(acts[0]?.chrome)).toContain("Mine");
    expect(JSON.stringify(acts[0]?.chrome)).not.toContain('"values":["a"]');
  });

  it("draws no questions or words field when no button can be pressed, and keeps the disabled one", async () => {
    open[0] = {
      ...card("card-in", "t-in", QUESTION),
      actions: [{ id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } }],
    } as never;
    const good = await link();
    const html = await (await fetch(`${good}c/card-in`)).text();
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<textarea");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Merge<\/button>/);
  });

  it("draws no form on a card with no button", async () => {
    open[0] = { ...card("card-in", "t-in"), actions: [] };
    const good = await link();
    const html = await (await fetch(`${good}c/card-in`)).text();
    expect(html).not.toContain("<form");
  });

  it("holds the default button for an answer a required question still lacks, as the window does", async () => {
    open[0] = card(
      "card-in",
      "t-in",
      '<fieldset><legend>Which?</legend><label><input type="radio" name="pick" value="a" required> A</label></fieldset>',
    );
    const good = await link();
    const response = await fetch(`${good}c/card-in`, form({ version: "o1/l1", button: "go" }));
    expect(response.status).toBe(422);
    expect(await response.text()).toContain("nothing was sent");
    expect(acts).toHaveLength(0);
  });

  it("refuses a consent button and an owner-only button, and presses nothing", async () => {
    const good = await link();
    for (const button of ["merge", "set"]) {
      const response = await fetch(`${good}c/card-in`, form({ version: "o1/l1", button }));
      expect(response.status).toBe(403);
      expect(await response.text()).toContain("Only the person who shared this page");
    }
    expect(acts).toHaveLength(0);
  });

  it("refuses a press on a card the client has read since redrawn, and draws it again", async () => {
    const good = await link();
    open[0] = { ...card("card-in", "t-in"), offerId: "o2" };
    const response = await fetch(`${good}c/card-in`, form({ version: "o1/l1", button: "go" }));
    expect(response.status).toBe(409);
    expect(await response.text()).toContain("changed before your answer arrived");
    expect(acts).toHaveLength(0);
  });

  it("presses nothing on a card outside the project, a missing field or another kind of body", async () => {
    const good = await link();
    expect(
      (await fetch(`${good}c/card-out`, form({ version: "o1/l1", button: "go" }))).status,
    ).toBe(404);
    expect((await fetch(`${good}c/card-in`, form({ version: "o1/l1" }))).status).toBe(422);
    const json = await fetch(`${good}c/card-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: "o1/l1", button: "go" }),
    });
    expect(json.status).toBe(400);
    const large = await fetch(
      `${good}c/card-in`,
      form({ version: "o1/l1", button: "go", words: "x".repeat(70_000) }),
    );
    expect(large.status).toBe(400);
    expect(acts).toHaveLength(0);
  });
});

describe("the address Settings copies", () => {
  it("names the public address kept with the key, and this computer's own when none or an unsafe one was given", async () => {
    const made = await answers.link("acme-client", "make", "https://answers.example.test/client/");
    expect(made).toMatch(/^https:\/\/answers\.example\.test\/client\/a\/[A-Za-z0-9_-]{43}\/$/);
    expect(await answers.link("acme-client", "copy")).toBe(made);
    for (const unsafe of [
      "http://answers.example.test",
      "https://user:pass@answers.example.test",
      "https://answers.example.test/?x=1",
      "not an address",
    ]) {
      // An address the check rejects makes no link and leaves the one the client has.
      expect(await answers.link("acme-client", "make", unsafe)).toBeNull();
      expect(await answers.link("acme-client", "copy")).toBe(made);
    }
  });

  it("keeps the public address when a new link is made with none typed, and End link clears it", async () => {
    await answers.link("acme-client", "make", "https://answers.example.test");
    const renewed = await answers.link("acme-client", "make");
    expect(renewed).toMatch(/^https:\/\/answers\.example\.test\/a\/[A-Za-z0-9_-]{43}\/$/);
    await answers.link("acme-client", "remove");
    expect(await answers.link("acme-client", "make")).toMatch(/^http:\/\/127\.0\.0\.1:\d+\//);
  });

  it("shows Settings only that a link exists, never the key", async () => {
    const good = await link();
    const key = new URL(good).pathname.split("/")[2] as string;
    const views = connector.store.views();
    expect(views[0]).toMatchObject({ answerLink: true });
    expect(JSON.stringify(views)).not.toContain(key);
  });

  it("ends the key when the client is moved to another project", async () => {
    const good = await link();
    connector.tick("acme-client", { project: "p-other" });
    expect((await fetch(`${good}c/card-out`)).status).toBe(404);
    expect(await answers.link("acme-client", "copy")).toBeNull();
  });

  it("starts one listener when two starts overlap, and ends it with the key", async () => {
    const fresh = new ConnectorAnswers(
      connector.store,
      { tools: connector.tools, style: () => "" },
      0,
    );
    try {
      const [first, second] = await Promise.all([fresh.server.listen(0), fresh.server.listen(0)]);
      expect(second).toBe(first);
      const port = fresh.server.port;
      expect(port).toBe(first);
      await fresh.link("acme-client", "remove");
      expect(fresh.server.port).toBeUndefined();
      await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
    } finally {
      fresh.server.close();
    }
  });

  it("makes no link on another port when a public address names the port that is taken", async () => {
    const taken = createServer();
    await new Promise<void>((resolve) => taken.listen(0, "127.0.0.1", resolve));
    const port = (taken.address() as { port: number }).port;
    const fresh = new ConnectorAnswers(
      connector.store,
      { tools: connector.tools, style: () => "" },
      port,
    );
    try {
      // Public address first: the listener falls back to another port, so no link is made.
      expect(await fresh.link("acme-client", "make", "https://answers.example.test")).toBeNull();
      expect(await fresh.link("acme-client", "remove")).toBeNull();
      // Fallback first: the listener is on another port, then a public address gets no link.
      expect(await fresh.link("acme-client", "make")).toMatch(/^http:\/\/127\.0\.0\.1:\d+\//);
      expect(fresh.server.port).not.toBe(port);
      expect(await fresh.link("acme-client", "make", "https://answers.example.test")).toBeNull();
      expect(await fresh.link("acme-client", "copy")).toBeNull();
    } finally {
      fresh.server.close();
      taken.close();
    }
  });

  it("makes no key for a service that is not a connected client", async () => {
    connector.tick("acme-client", { project: null });
    expect(await answers.link("acme-client", "make")).toBeNull();
    expect(await answers.link("nobody", "make")).toBeNull();
    expect(await answers.link("acme-client", "copy")).toBeNull();
  });
});
