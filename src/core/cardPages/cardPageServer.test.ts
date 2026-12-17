import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { throughNow } from "../askedFromTheCommand";
import { CardPageServer } from "./cardPageServer";
import { CARD_PAGES_FILE, CardPageStore } from "./cardPageStore";
import { CardPages } from "./cardPages";

/**
 * FORK-496: a page decides its cards as the captain, over a real socket with
 * the real store and lifecycle. The core's requests are stood in by one table
 * of cards; tests/e2e/card-pages.spec.ts drives the real ones.
 */

const QUESTION =
  '<fieldset required><legend>Which one?</legend><label><input type="radio" name="pick" value="a" required> Option A</label><label><input type="radio" name="pick" value="b"> Option B</label></fieldset>';
const card = (id: string, actions: Card["actions"], body = "<p>Words.</p>") =>
  ({
    id,
    title: `Title of ${id}`,
    body,
    author: "crewmate",
    offerId: "offer-1",
    lifecycleId: "life-1",
    actions,
  }) as unknown as Card;

let dir: string;
let open: Card[];
let acts: { args: unknown[]; through: string | undefined }[];
let fronted: [string, string][];
let approving: string[];
let server: CardPageServer;
let pages: CardPages;
let base: string;
let pageId: string;
let key: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "card-page-server-"));
  acts = [];
  fronted = [];
  approving = ["Ana's iPhone"];
  open = [
    card("card-merge", [{ id: "merge", label: "Merge", default: true }], QUESTION),
    card("card-secret", [
      {
        id: "deny:1",
        label: "Not now",
        declines: true,
        effect: { kind: "host", op: "secrets-decision", arg: "d" },
      },
      {
        id: "allow-once:1",
        label: "Only this time",
        effect: { kind: "host", op: "secrets-decision", arg: "a" },
      },
    ]),
    card("card-outside", [{ id: "go", label: "Go" }]),
  ];
  const store = new CardPageStore(dir);
  pages = new CardPages({
    store,
    look: (id) => open.find((one) => one.id === id) && { title: `Title of ${id}`, closed: false },
    raise: () => {},
    withdraw: () => {},
    now: () => 1_000,
  });
  server = new CardPageServer({
    pages,
    screens: {
      list: () => [
        { screen: "desk", on: "Desk", kind: "window", card: null, visible: true, since: 1 },
        { screen: "phone", on: "Ana's iPhone", kind: "phone", card: null, visible: true, since: 1 },
      ],
      front: (screen, id) => fronted.push([screen, id]),
    },
    approvingDevices: () => approving,
    webViewLink: () => undefined,
    style: () => "",
    port: 0,
    interfaces: () => ({}),
  });
  server.bind(async (channel, args) => {
    if (channel === "inf:cards:list") return open;
    if (channel === "inf:cards:past") return null;
    if (channel === "inf:cards:thread") return { cardId: args[0], messages: [] };
    if (channel === "inf:cards:act") acts.push({ args, through: throughNow() });
    return { ok: true };
  });
  pages.serveWith(server);
  const answer = pages.gather("task-1", {
    cardIds: ["card-merge", "card-secret"],
    title: "Review",
  });
  if (!answer.ok) throw new Error(answer.text);
  pageId = answer.pageId;
  key = JSON.parse(readFileSync(join(dir, CARD_PAGES_FILE), "utf8")).pages[0].key;
  await server.settled();
  base = `http://${server.addresses()[0]}`;
});
afterEach(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (path: string, init: RequestInit = {}, withKey = key) =>
  fetch(`${base}/api/${pageId}${path}`, {
    ...init,
    headers: { "x-infinitary-page-key": withKey, ...init.headers },
  });
const press = (id: string, fields: Record<string, string>) =>
  call(`/c/${id}/press`, { method: "POST", body: new URLSearchParams(fields) });

describe("who the page answers", () => {
  it("gives the same 404 for a wrong key, a card outside the page and an ended page", async () => {
    const wrong = await call("", {}, "not-the-key");
    const outside = await call("/c/card-outside");
    pages.end(pageId);
    // The listener closes with the last page, so keep one up to ask the ended one.
    pages.gather("task-2", { cardIds: ["card-merge"], title: "Other" });
    await server.settled();
    const ended = await call("");
    const answers = await Promise.all(
      [wrong, outside, ended].map(async (one) => [one.status, await one.text()]),
    );
    expect(answers).toEqual([
      [404, "Not found\n"],
      [404, "Not found\n"],
      [404, "Not found\n"],
    ]);
  });

  it("serves the shell and the key's cards, and stops listening with no page up", async () => {
    expect((await fetch(`${base}/c/${pageId}`)).status).toBe(200);
    const body = await (await call("")).text();
    expect(body).toContain("Title of card-merge");
    expect(body).not.toContain("Title of card-outside");
    expect(server.address(pageId, key)).toBe(`${base}/c/${pageId}#key=${key}`);
    pages.end(pageId);
    await server.settled();
    expect(server.addresses()).toEqual([]);
  });

  it("refuses another site's page and a Host that is not this computer's", async () => {
    const asked = (headers: Record<string, string>) =>
      new Promise<number | undefined>((resolve, reject) => {
        const url = new URL(`${base}/c/${pageId}`);
        httpRequest(
          { host: url.hostname, port: url.port, path: url.pathname, headers },
          (answer) => {
            answer.resume();
            resolve(answer.statusCode);
          },
        )
          .on("error", reject)
          .end();
      });
    expect(await asked({ origin: "http://evil.example" })).toBe(403);
    expect(await asked({ host: "evil.example.com" })).toBe(403);
    expect(await asked({ origin: base })).toBe(200);
  });
});

// FORK-496: a sweep that rebound on every tick dropped the requests in flight.
describe("an address that will not bind", () => {
  it("is tried once, not on every sweep, and leaves loopback listening", async () => {
    const warned: string[] = [];
    const elsewhere = new CardPageServer({
      pages,
      screens: { list: () => [], front: () => {} },
      approvingDevices: () => [],
      webViewLink: () => undefined,
      style: () => "",
      port: 0,
      // A tailnet address no interface here holds.
      interfaces: () => ({
        utun9: [
          {
            address: "100.64.255.254",
            netmask: "255.192.0.0",
            family: "IPv4",
            mac: "00:00:00:00:00:00",
            internal: false,
            cidr: "100.64.255.254/10",
          },
        ],
      }),
      log: (words) => warned.push(words),
    });
    elsewhere.sync(1);
    await elsewhere.settled();
    elsewhere.sync(1);
    await elsewhere.settled();
    expect(warned).toHaveLength(1);
    expect(elsewhere.addresses()).toEqual([expect.stringMatching(/^127\.0\.0\.1:\d+$/)]);
    await elsewhere.close();
  });
});

describe("a press", () => {
  const version = "offer-1/life-1";

  it("goes to the captain's own act with the card's offer and lifecycle, marked page", async () => {
    const done = await press("card-merge", { version, button: "merge", "q:pick": "b" });
    expect(done.status).toBe(200);
    expect(await done.text()).toContain("Done: Merge.");
    expect(acts).toHaveLength(1);
    expect(acts[0]?.through).toBe("page");
    const [cardId, action, source, value, submission] = acts[0]?.args ?? [];
    expect([cardId, action, source]).toEqual(["card-merge", "merge", "chrome"]);
    expect(value).toMatchObject({ answers: [{ name: "pick", values: ["b"] }] });
    expect(submission).toMatchObject({ offerId: "offer-1", lifecycleId: "life-1" });
  });

  it("holds the default button until the required question is answered", async () => {
    const held = await press("card-merge", { version, button: "merge" });
    expect(await held.text()).toContain("Answer the required questions first: pick");
    expect(acts).toEqual([]);
  });

  it("presses nothing on a card that changed", async () => {
    const stale = await press("card-merge", { version: "offer-0/life-1", button: "merge" });
    expect(stale.status).toBe(409);
    expect(acts).toEqual([]);
  });

  it("never presses an approval of a secret, and sends the card to the approving phone", async () => {
    const section = await (await call("/c/card-secret")).text();
    expect(section).not.toContain('value="allow-once:1"');
    expect(section).toContain('value="deny:1"');
    expect((await press("card-secret", { version, button: "allow-once:1" })).status).toBe(409);
    expect(acts).toEqual([]);
    const sent = await call("/c/card-secret/phone", { method: "POST" });
    expect(await sent.text()).toContain("Sent to Ana&#39;s iPhone");
    expect(fronted).toEqual([["phone", "card-secret"]]);
    approving = [];
    const none = await call("/c/card-secret/phone", { method: "POST" });
    expect(await none.text()).toContain("Open Infinitary on your approving phone");
    expect(fronted).toHaveLength(1);
  });
});
