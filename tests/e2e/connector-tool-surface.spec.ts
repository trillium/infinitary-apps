import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import type { Card } from "../../src/shared/cards";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { settingsSection } from "./settings";
import { shownCard } from "./stack";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * The connector's tools, called live from a shell as a connected program calls
 * them, in a throwaway home (docs/connector.md, "The tools"). Two programs are
 * connected: one allowed to answer cards, and one that is not.
 *
 * - Promised result: `cards` and `card` read the seeded decision with its
 *   buttons and version; `read_cards` reads two cards in one call; `tasks`
 *   answers the board; `chat_send` takes a line with words and no tag; `choose`
 *   presses a button at the card's version and answers the card closed, and a
 *   malformed press is refused with the reason; a program not allowed to answer
 *   is not offered `choose`.
 * - Data: two seeded decisions, and a connector file with one program that has
 *   the answer ability and one that has read and talk only.
 * - Completion signal: each tool's answer read from the shell, and the tool list
 *   read from the program that may not answer.
 * - Platform prerequisites: `/bin/sh`; the hermetic launcher only.
 * - Shared resources: none; the command link goes to a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 */

const ANSWERER = "answerer";
const READER = "reader";

const RELEASE: Card = {
  id: "card-release-window",
  title: "Choose the release window",
  author: "firstmate",
  meta: "firstmate",
  status: "ready",
  priority: 20,
  createdAt: 1_797_000_000_000,
  body: "<p>Choose when to publish the release.</p>",
  actions: [
    { id: "hold", label: "Hold the release", variant: "secondary" },
    { id: "morning", label: "Tomorrow morning", variant: "primary", default: true },
  ],
};
const DEPLOY: Card = {
  id: "card-docs-deploy",
  title: "Deploy the docs site",
  author: "firstmate",
  meta: "firstmate",
  status: "ready",
  priority: 10,
  createdAt: 1_797_000_060_000,
  body: "<p>The docs site build passed.</p>",
  actions: [
    { id: "later", label: "After the release", variant: "secondary" },
    { id: "deploy", label: "Deploy now", variant: "primary", default: true },
  ],
};

let opened: LaunchedApp[] = [];
test.afterEach(async () => {
  for (const app of opened.reverse()) await app.close();
  opened = [];
});

/** The line Settings shows, run by `/bin/sh` as a program's MCP client runs it. */
function run(line: string, args: string[]): Promise<string> {
  const path = (process.env.PATH ?? "")
    .split(":")
    .filter((entry) => !entry.includes("Infinitary"))
    .join(":");
  return new Promise((done, fail) => {
    execFile(
      "/bin/sh",
      ["-c", `${line} ${args.join(" ")}`],
      { env: { PATH: path, HOME: process.env.HOME } },
      (error, stdout) => (error ? fail(error) : done(stdout)),
    );
  });
}

let rpcId = 0;
/** One JSON-RPC line a service sends, as `infinitary-axi mcp` passes it to `mcp-call`. */
async function rpc(
  line: string,
  service: string,
  method: string,
  params: object,
): Promise<Record<string, unknown>> {
  rpcId += 1;
  const sent = JSON.stringify({ jsonrpc: "2.0", id: rpcId, method, params });
  return JSON.parse(await run(line, ["mcp-call", service, `'${sent}'`]));
}

type Answer = { isError?: boolean; content: { text: string }[] };

/** A tool's answer as the service reads it, parsed; a refusal comes back as its text. */
async function call(
  line: string,
  service: string,
  name: string,
  args: object,
): Promise<{ ok: boolean; text: string; value: unknown }> {
  const out = await rpc(line, service, "tools/call", { name, arguments: args });
  const result = out.result as Answer;
  const text = result.content[0]?.text ?? "";
  return { ok: !result.isError, text, value: result.isError ? null : JSON.parse(text) };
}

/**
 * A home with both decisions, the command linked the way Settings does and
 * the two programs connected from a connector file the app reads at start.
 */
async function connectedHome(): Promise<{ home: LaunchedApp; line: string }> {
  const userDataDir = scratchDir("infinitary-connector-tool-surface-");
  const db = openDatabase(userDataDir);
  try {
    const store = new CardStore(db);
    store.upsert(RELEASE);
    store.upsert(DEPLOY);
  } finally {
    db.close();
  }
  mkdirSync(join(userDataDir, "connector"), { recursive: true });
  const connected = (name: string, abilities: string[]) => ({
    name,
    state: "connected",
    paused: false,
    abilities,
    grants: [],
    asked: { abilities: ["read", "notes", "talk", "answer", "run"], grants: [] },
    connectedAt: Date.now(),
    picks: [],
    channels: {},
  });
  // e2e-fixture: input -- Seed the saved connector file the way the connect card leaves it, which the app reads at start.
  writeFileSync(
    join(userDataDir, "connector", "connector.json"),
    JSON.stringify({
      version: 1,
      services: [
        connected(ANSWERER, ["read", "talk", "answer"]),
        connected(READER, ["read", "talk"]),
      ],
    }),
  );
  const linkDir = scratchDir("infinitary-connector-tool-surface-link-");
  const home = await launchApp({
    userDataDir,
    withMockProvider: true,
    env: { INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  opened.push(home);
  const { app, page } = home;
  await expect(shownCard(page, RELEASE.title).or(shownCard(page, DEPLOY.title))).toBeVisible();

  await runFromSearch(app, page, "settings.integrations");
  const integrations = settingsSection(page, "integrations");
  const toggle = integrations.getByRole("switch", { name: INBOX_WORDS.toggle });
  await focusOn(toggle);
  await pressKey(toggle, "Space");
  const link = integrations.getByRole("button", { name: INBOX_WORDS.link });
  await focusOn(link);
  await pressKey(link, "Enter");
  await expect.poll(() => existsSync(join(linkDir, INFINITARY_COMMAND))).toBe(true);
  const line = (await integrations.locator("[data-inbox-line]").textContent()) ?? "";
  return { home, line };
}

test("a connected program reads cards and tasks, presses a button and is refused what it may not do", async () => {
  test.setTimeout(240_000);
  const { line } = await connectedHome();

  // The tool list: the answering program is offered choose; the reader is not.
  const answererTools = (await rpc(line, ANSWERER, "tools/list", {})).result as {
    tools: { name: string }[];
  };
  const readerTools = (await rpc(line, READER, "tools/list", {})).result as {
    tools: { name: string }[];
  };
  const answererNames = answererTools.tools.map((one) => one.name);
  const readerNames = readerTools.tools.map((one) => one.name);
  expect(answererNames).toEqual(
    expect.arrayContaining(["cards", "card", "read_cards", "tasks", "chat_send", "choose"]),
  );
  expect(readerNames).toEqual(
    expect.arrayContaining(["cards", "card", "read_cards", "tasks", "chat_send"]),
  );
  expect(readerNames).not.toContain("choose");

  // cards lists both decisions; card reads one with its buttons and version.
  const listed = await call(line, ANSWERER, "cards", {});
  expect(listed.ok).toBe(true);
  expect(JSON.stringify(listed.value)).toContain(RELEASE.id);
  expect(JSON.stringify(listed.value)).toContain(DEPLOY.id);

  const one = await call(line, ANSWERER, "card", { card: RELEASE.id });
  expect(one.ok).toBe(true);
  const read = one.value as {
    id: string;
    version: string;
    actions: { id: string; label: string }[];
  };
  expect(read.id).toBe(RELEASE.id);
  // The app adds its own Decline to a decision with no way to say no, so the seeded buttons lead.
  expect(read.actions.map((action) => action.id).slice(0, 2)).toEqual(["hold", "morning"]);

  // read_cards reads both in one call.
  const batch = await call(line, ANSWERER, "read_cards", { cards: [RELEASE.id, DEPLOY.id] });
  expect(batch.ok).toBe(true);
  expect(JSON.stringify(batch.value)).toContain(DEPLOY.id);

  // tasks answers the board, whatever it holds.
  const board = await call(line, ANSWERER, "tasks", {});
  expect(board.ok).toBe(true);

  // chat_send with words and no tag goes to the first mate.
  const sent = await call(line, ANSWERER, "chat_send", {
    channel: "live",
    words: "The release window is in front of you.",
  });
  expect(sent.ok).toBe(true);

  // A malformed press is refused with its reason, and the card stays open.
  const malformed = await call(line, ANSWERER, "choose", {
    card: RELEASE.id,
    version: read.version,
    button: "no-such-button",
  });
  expect(malformed.ok).toBe(false);
  expect(malformed.text.length).toBeGreaterThan(0);

  // A press at the card's version answers the card with how it ended.
  const pressed = await call(line, ANSWERER, "choose", {
    card: RELEASE.id,
    version: read.version,
    button: "morning",
  });
  expect(pressed.ok).toBe(true);

  // The program that may not answer is refused choose by the tool's own gate.
  const refused = await call(line, READER, "choose", {
    card: DEPLOY.id,
    version: "",
    button: "deploy",
  });
  expect(refused.ok).toBe(false);
});
