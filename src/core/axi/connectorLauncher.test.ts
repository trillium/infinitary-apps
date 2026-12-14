import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CONNECTOR_ABILITIES } from "@shared/connector";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bundleAxiProcess } from "../../../tests/helpers/axiProcessBundle";
import { fakeHost, quotaFixture, waitFor } from "../../../tests/helpers/bootedCore";
import { claimedPort } from "../../../tests/helpers/claimedPort";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { startConnection } from "../connection/connection";
import { type Core, startCore } from "../index";
import { INBOX_ID } from "../integrations/providers/inbox";
import { catalogRefreshesSettled } from "../pi/modelRuntime";
import { forkChildProcess } from "../sql/forkChildProcess";
import { seedTask } from "../tasks/seedTask";
import { openCommandDoor } from "./commandDoor";

vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);
vi.setConfig({ testTimeout: 60_000 });

/**
 * docs/connector.md: an MCP client runs `infinitary-axi mcp --as <name>` for
 * real - the shell launcher by sh with the system's curl, the local door's
 * pinned TLS, the command process bundled as the app builds it and the whole
 * core - and the captain allows it on its connect card.
 */

const BIN_DIR = resolve(__dirname, "../../../resources/axi-bin");

let userDataDir: string;
let core: Core;
let connection: ReturnType<typeof startConnection>;
let closeDoor: () => void;
let app: ChildProcessWithoutNullStreams;
let entry: string;

/** The core with its command door and connection, as the app opens them. */
async function boot(): Promise<void> {
  core = await startCore({ ...fakeHost(userDataDir).host, axiProcess: forkChildProcess(entry) });
  const door = openCommandDoor(core, { appPid: app.pid });
  if (!door) throw new Error("the core opened no command process");
  closeDoor = () => door.close();
  connection = startConnection({
    dispatch: core.dispatch,
    events: core.events,
    devices: core.services.devices,
    port: await claimedPort(),
    localDoor: core.paths.localDoorDir,
    command: door.serve,
  });
  await connection.settled();
  await core.services.integrations.signIn(INBOX_ID);
}

beforeAll(async () => {
  entry = await bundleAxiProcess();
  userDataDir = scratchDir("infinitary-connector-");
  quotaFixture("infinitary-connector-quota-");
  process.env.PI_OFFLINE = "1";
  app = spawn("/bin/sh", ["-s"], { stdio: "pipe" });
  await boot();
}, 90_000);

afterAll(async () => {
  app?.kill();
  closeDoor?.();
  await connection?.close();
  core?.dispose();
  await catalogRefreshesSettled();
  delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
});

/** One MCP client session: the launcher on stdio, one request line at a time. */
function client(service: string, flags: string[] = []) {
  const child = spawn(
    "/bin/sh",
    [join(BIN_DIR, "infinitary-axi"), "mcp", "--as", service, ...flags],
    {
      env: {
        PATH: process.env.PATH ?? "",
        HOME: scratchDir("infinitary-connector-home-"),
        INFINITARY_DATA: userDataDir,
      },
    },
  );
  let buffer = "";
  const lines: string[] = [];
  const exited = new Promise<number | null>((resolve) => child.on("exit", resolve));
  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
      lines.push(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
    }
  });
  let id = 0;
  const ask = async (method: string, params: unknown, idLast = false) => {
    id += 1;
    const mine = id;
    // The SDK writes method and params before the id, so a fallback reply must find it there too.
    const request = idLast
      ? { jsonrpc: "2.0", method, params, id: mine }
      : { jsonrpc: "2.0", id: mine, method, params };
    child.stdin.write(`${JSON.stringify(request)}\n`);
    await waitFor(() => lines.some((one) => one.includes(`"id":${mine},`)), 90_000);
    return JSON.parse(lines.find((one) => one.includes(`"id":${mine},`)) ?? "null") as {
      result?: { tools?: unknown[]; isError?: boolean; content?: { text: string }[] };
      error?: { message: string };
    };
  };
  const askStringId = async (method: string, params: unknown, name: string) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params, id: name })}\n`);
    await waitFor(() => lines.some((one) => one.includes(`"id":"${name}"`)), 90_000);
    return JSON.parse(lines.find((one) => one.includes(`"id":"${name}"`)) ?? "null") as {
      error?: { message: string };
    };
  };
  return {
    call: (method: string, params: unknown = {}) => ask(method, params),
    /** Starts a request and gives its answer later, so a second call can pass it. */
    send: (method: string, params: unknown = {}) => ask(method, params),
    callStringIdLast: askStringId,
    callIdLast: (method: string, params: unknown = {}) => ask(method, params, true),
    /** The lines the launcher wrote with no request of the client's, in order. */
    updates: () =>
      lines.flatMap((one) => {
        const parsed = JSON.parse(one) as { method?: string; params?: { uri?: string } };
        return parsed.method === "notifications/resources/updated" ? [parsed.params?.uri] : [];
      }),
    /** The client closes its end of stdio, as one does when it quits. */
    end: () => child.stdin.end(),
    exited,
    close: () => child.kill(),
    /** The launcher is killed past its traps, as SIGKILL does. */
    killHard: () => child.kill("SIGKILL"),
  };
}

/** How many of a service's listens wait in the app now, read from the process table. */
function listensOf(service: string): number {
  const table = spawnSync("ps", ["-A", "-o", "args="], { encoding: "utf8" }).stdout;
  return table
    .split("\n")
    .filter((args) => args.includes(`mcp-listen ${service} --session `) && !args.includes("--end"))
    .length;
}

/** The captain's own press of the connect card's Allow, as the window sends it. */
function allowOnCard(service: string, grants: string[]) {
  core.services.supervisor.cardActions.act(`card-connector-${service}`, "allow", "chrome", {
    answers: [
      { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
      { name: "grants", values: grants, changed: true },
    ],
  });
}

function probeCard(
  id: string,
  action: { id: string; label: string; effect?: { kind: string; after?: string } },
) {
  core.services.supervisor.cards.hostCards.raiseHostCard({
    id,
    title: "A probe",
    meta: "the app",
    body: "<p>Go ahead?</p>",
    actions: [action as never],
  });
}

const reading = (result: { result?: { content?: { text: string }[] } }) =>
  result.result?.content?.[0]?.text ?? "";

/** A connected program allowed to read, with no consent. */
async function reader(service: string) {
  const mcp = client(service);
  await mcp.call("tools/list");
  allowOnCard(service, []);
  const use = async (name: string, args: Record<string, unknown>) => {
    const answer = await mcp.call("tools/call", { name, arguments: args });
    return { refused: answer.result?.isError === true, text: reading(answer) };
  };
  return {
    mcp,
    use,
    read: async (name: string, args: Record<string, unknown>) =>
      JSON.parse((await use(name, args)).text),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Runs `seed` with the clock set `days` days back, so what it closes closed
 * before the task board's week and only the record's own reads reach it.
 */
function daysAgo<T>(days: number, seed: () => T): T {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - days * DAY_MS });
  try {
    return seed();
  } finally {
    vi.useRealTimers();
  }
}

/** A task that showed one card, its card closed by its crewmate, then merged. */
function mergedWithCard(id: string, title: string, repoId?: string): string {
  const tasks = core.services.tasks;
  const cards = core.services.supervisor.cards;
  seedTask(tasks, { id, title, status: "running", ...(repoId ? { repoId } : {}) });
  const card = cards.emitCrewmateCard(
    id,
    { title: `${title}: ready`, body: `<p>${title} is ready to merge.</p>`, actions: [] },
    "route",
  );
  cards.close(card, { kind: "crewmate", taskId: id });
  tasks.close(id, { status: "done", reason: "merged", actor: "host" });
  return card;
}

describe("infinitary-axi mcp --as <name>", () => {
  it("is refused until the captain presses Allow on the connect card, then serves the 23 tools", async () => {
    const mcp = client("scripted-chat");
    try {
      const refused = await mcp.call("tools/list");
      expect(refused.error?.message).toContain("waiting for you to allow it");
      const card = core.services.supervisor.cards
        .snapshot()
        .find((one) => one.id === "card-connector-scripted-chat");
      expect(card?.actions?.map((one) => one.id)).toEqual(["allow", "not-now"]);

      allowOnCard("scripted-chat", []);
      const listed = await mcp.call("tools/list");
      expect(listed.result?.tools).toHaveLength(23);
    } finally {
      mcp.close();
    }
  });

  it("refuses a merge without its grant and the connect card's Allow to every service, and presses an ordinary button", async () => {
    const mcp = client("scripted-chat");
    const other = client("other-chat");
    try {
      await other.call("tools/list");
      probeCard("card-probe-merge", {
        id: "merge",
        label: "Merge",
        effect: { kind: "merge", after: "close" },
      });
      probeCard("card-probe-plain", { id: "ok", label: "OK" });
      const version = async (card: string) => {
        const read = await mcp.call("tools/call", { name: "card", arguments: { card } });
        return JSON.parse(reading(read)).version as string;
      };

      const merge = await mcp.call("tools/call", {
        name: "choose",
        arguments: {
          card: "card-probe-merge",
          version: await version("card-probe-merge"),
          button: "merge",
        },
      });
      expect(merge.result?.isError).toBe(true);
      expect(reading(merge)).toContain("holds no merge grant");

      const allow = await mcp.call("tools/call", {
        name: "choose",
        arguments: {
          card: "card-connector-other-chat",
          version: await version("card-connector-other-chat"),
          button: "allow",
        },
      });
      expect(allow.result?.isError).toBe(true);
      expect(reading(allow)).toContain("cannot press that button");
      expect((await other.call("tools/list")).error?.message).toContain(
        "waiting for you to allow it",
      );

      const plain = await mcp.call("tools/call", {
        name: "choose",
        arguments: {
          card: "card-probe-plain",
          version: await version("card-probe-plain"),
          button: "ok",
        },
      });
      expect(plain.result?.isError).toBeUndefined();
      expect(reading(plain)).toContain("OK");

      expect(core.services.connector.remove("scripted-chat")).toBe(true);
      const after = await mcp.call("tools/list");
      expect(after.error?.message).toContain("waiting for you to allow it");
    } finally {
      mcp.close();
      other.close();
    }
  });

  it("carries a 300 KB line, answers a line past the door's 1 MiB with its id, refuses a name starting with a dash, and answers a later call while a slow one waits", async () => {
    const mcp = client("big-chat");
    try {
      await mcp.call("tools/list");
      allowOnCard("big-chat", []);
      const long = await mcp.call("tools/call", {
        name: "note",
        arguments: { text: "x".repeat(300 * 1024) },
      });
      expect(long.error).toBeUndefined();
      expect(long.result?.isError).toBe(true);
      expect(reading(long)).toContain("note: text");

      const past = await mcp.callIdLast("tools/call", {
        name: "note",
        arguments: { text: "x".repeat(2048 * 1024) },
      });
      expect(past.error?.message).toContain("too long");

      // The launcher's id match reads strings, so an unmatched brace in a text, with the id last, still finds the id.
      const braces = await mcp.callIdLast("tools/call", {
        name: "note",
        arguments: { text: `{ \\"id\\": 1 ${"{".repeat(2048 * 1024)}` },
      });
      expect(braces.error?.message).toContain("too long");

      // A string id of 24 MB comes back whole, and in time that grows with its length: a scan that
      // copied the id so far on every 256-byte piece took 256 times as long as on 1.5 MB, a linear one
      // 16 times. The bound is that ratio, not seconds, so machine load does not decide it.
      const timeIdOf = async (size: number) => {
        const started = Date.now();
        const named = await mcp.callStringIdLast(
          "tools/call",
          { name: "note", arguments: { text: "x".repeat(2048 * 1024) } },
          `request-${"k".repeat(size)}`,
        );
        expect(named.error?.message).toContain("too long");
        return Date.now() - started;
      };
      const small = await timeIdOf(1_500_000);
      const large = await timeIdOf(24_000_000);
      expect(large).toBeLessThan(60 * Math.max(small, 500));

      // A request past 1 MiB that is all short strings, empty arrays, escaped quotes or backslashes is
      // read in time that grows with its length: a scan that measured the whole line on every step
      // took over 20 s on 3 MB and over a minute at 18 MB, past the SDK's 60 s.
      for (const arguments_ of [
        { text: "x", more: Array.from({ length: 300_000 }, () => "ab") },
        { text: "x", more: Array.from({ length: 1_000_000 }, () => []) },
        { text: '"'.repeat(1_500_000) },
        { text: "\\".repeat(1_500_000) },
      ]) {
        const started = Date.now();
        const many = await mcp.callIdLast("tools/call", { name: "note", arguments: arguments_ });
        expect(many.error?.message).toContain("too long");
        expect(Date.now() - started).toBeLessThan(20_000);
      }

      const slow = mcp.send("tools/call", {
        name: "talk_to_first_mate",
        arguments: { words: "hello" },
      });
      const quick = await mcp.call("tools/list");
      expect(quick.result?.tools).toHaveLength(23);
      await slow;
    } finally {
      mcp.close();
    }

    const dashed = spawnSync("/bin/sh", [join(BIN_DIR, "infinitary-axi"), "mcp", "--as", "-x"], {
      env: { PATH: process.env.PATH ?? "", INFINITARY_DATA: userDataDir },
      encoding: "utf8",
    });
    expect(dashed.status).toBe(2);
    expect(dashed.stdout).toContain("VALIDATION_ERROR");
  }, 120_000);

  // INA-115's approved plan, part 1: each ability and each consent kind the
  // service asks for is its own row on the connect card, ticked as asked.
  it("ticks the connect card's rows as --abilities and --grants ask, Allow grants those, and an unknown word is refused", async () => {
    const asking = client("deploy-bot", [
      "--abilities",
      "read,answer",
      "--grants",
      "merge,request_write",
    ]);
    const typo = client("typo-bot", ["--grants", "merge,deploy"]);
    try {
      expect((await asking.call("tools/list")).error?.message).toContain(
        "waiting for you to allow it",
      );
      const card = core.services.supervisor.cards
        .snapshot()
        .find((one) => one.id === "card-connector-deploy-bot");
      const ticked = [...(card?.body ?? "").matchAll(/value="([a-z_]+)" checked/g)].map(
        (one) => one[1],
      );
      expect(ticked).toEqual(["read", "answer", "merge", "request_write"]);
      // The captain presses Allow with the ticks as the card drew them.
      core.services.supervisor.cardActions.act("card-connector-deploy-bot", "allow", "chrome", {
        answers: [
          { name: "abilities", values: ["read", "answer"], changed: false },
          { name: "grants", values: ["merge", "request_write"], changed: false },
        ],
      });
      const listed = (await asking.call("tools/list")).result as { tools: { name: string }[] };
      const names = listed.tools.map((tool) => tool.name);
      expect(names).toEqual(expect.arrayContaining(["cards", "card", "choose", "done"]));
      expect(names).not.toContain("note");
      expect(names).not.toContain("talk_to_first_mate");
      expect(names).not.toContain("task_button");
      expect(core.services.connector.store.views()).toContainEqual(
        expect.objectContaining({ name: "deploy-bot", grants: ["merge", "request_write"] }),
      );

      const refused = await typo.call("initialize", {});
      expect(refused.error?.message).toBe(
        "--grants takes merge, discard, request_write, allows, validation, required_action, browser, integration, danger; deploy is not one of them",
      );
      expect((await typo.call("tools/list")).error?.message).toContain("deploy is not one of them");
      expect(
        core.services.supervisor.cards
          .snapshot()
          .some((one) => one.id === "card-connector-typo-bot"),
      ).toBe(false);
    } finally {
      asking.close();
      typo.close();
    }
  });

  // INA-115's approved plan, part 1: the resources infinitary://cards,
  // infinitary://card/{id}, infinitary://conversation and infinitary://task/{key}.
  it("reads the four resources as their tools answer them, an ended card as its past card, and refuses what it does not serve", async () => {
    const mcp = client("resource-reader");
    const blind = client("note-taker");
    try {
      expect((await mcp.call("resources/list")).error?.message).toContain(
        "waiting for you to allow it",
      );
      allowOnCard("resource-reader", []);
      const init = await mcp.call("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "probe", version: "1" },
      });
      expect((init.result as { capabilities?: unknown }).capabilities).toEqual({
        tools: {},
        resources: { subscribe: true, listChanged: false },
      });
      const listed = (await mcp.call("resources/list")).result as { resources: { uri: string }[] };
      expect(listed.resources.map((one) => one.uri)).toEqual([
        "infinitary://cards",
        "infinitary://conversation",
      ]);
      const templates = (await mcp.call("resources/templates/list")).result as {
        resourceTemplates: { uriTemplate: string }[];
      };
      expect(templates.resourceTemplates.map((one) => one.uriTemplate)).toEqual([
        "infinitary://card/{id}",
        "infinitary://task/{key}",
      ]);

      probeCard("card-probe-read", { id: "ok", label: "OK" });
      const task = seedTask(core.services.tasks, {
        id: "task-read",
        title: "Fix the nightly crawl",
        status: "running",
      });
      const read = async (uri: string) =>
        (
          (await mcp.call("resources/read", { uri })).result as {
            contents: { uri: string; mimeType: string; text: string }[];
          }
        ).contents;
      for (const [uri, name, args] of [
        [
          "infinitary://card/card-probe-read",
          "card",
          { card: "card-probe-read", full: true, thread: true },
        ],
        [`infinitary://task/${task.key}`, "task", { key: task.key }],
        ["infinitary://conversation", "conversation", {}],
        ["infinitary://cards", "cards", {}],
      ] as const) {
        const contents = await read(uri);
        expect(contents).toEqual([{ uri, mimeType: "application/json", text: expect.any(String) }]);
        expect(contents[0]?.text).toBe(
          reading(await mcp.call("tools/call", { name, arguments: args })),
        );
      }
      core.services.supervisor.cardActions.act("card-probe-read", "ok", "chrome", {});
      const ended = JSON.parse((await read("infinitary://card/card-probe-read"))[0]?.text ?? "{}");
      expect(ended).toMatchObject({ past: true, card: { id: "card-probe-read" } });

      for (const [uri, says] of [
        ["infinitary://secrets", "infinitary://secrets is not a resource of this server"],
        ["infinitary://card/card-none", "No card card-none"],
        ["infinitary://task/INA-0", "No task INA-0"],
      ]) {
        const refused = (await mcp.call("resources/read", { uri })) as {
          error?: { code: number; message: string };
        };
        expect(refused.error?.code).toBe(-32002);
        expect(refused.error?.message).toContain(says);
      }

      await blind.call("tools/list");
      core.services.supervisor.cardActions.act("card-connector-note-taker", "allow", "chrome", {
        answers: [
          { name: "abilities", values: ["notes"], changed: true },
          { name: "grants", values: [], changed: true },
        ],
      });
      expect(
        (await blind.call("resources/read", { uri: "infinitary://cards" })).error?.message,
      ).toBe("note-taker was not allowed to read; resources are in that ability");
    } finally {
      mcp.close();
      blind.close();
    }
  });

  // INA-115's approved plan, part 1: subscriptions fed by the watch - a
  // service hears a new or redrawn card, a thread answer, a first mate reply
  // and a crewmate's report.
  it("writes an update line for each subscribed resource that changes, none after unsubscribe, keeps them across a restart of the app, and exits when the client closes stdin", async () => {
    const mcp = client("resource-watcher");
    const heard = (uri: string, times = 1, withinMs = 20_000) =>
      waitFor(() => mcp.updates().filter((one) => one === uri).length >= times, withinMs);
    try {
      await mcp.call("tools/list");
      allowOnCard("resource-watcher", []);
      // Each listen is a command process of the app's, so a client that has
      // not subscribed keeps none.
      await mcp.call("tools/call", { name: "cards", arguments: {} });
      expect(listensOf("resource-watcher")).toBe(0);
      probeCard("card-probe-watch", { id: "ok", label: "OK" });
      const ask = core.services.tasks.capture.openAsk({
        id: "ask-connector-watch",
        text: "Is the nightly crawl fixed?",
      });
      const task = seedTask(core.services.tasks, {
        id: "task-watch",
        title: "Fix the nightly crawl",
        status: "running",
      });
      const card = "infinitary://card/card-probe-watch";
      const taskUri = `infinitary://task/${task.key}`;
      for (const uri of ["infinitary://cards", card, "infinitary://conversation", taskUri])
        expect((await mcp.call("resources/subscribe", { uri })).result).toEqual({});
      await waitFor(() => listensOf("resource-watcher") >= 1, 20_000);
      const unknown = (await mcp.call("resources/subscribe", {
        uri: "infinitary://card/card-none",
      })) as { error?: { code: number } };
      expect(unknown.error?.code).toBe(-32002);

      // A new card changes the open cards, and nothing the subscribed card shows: the
      // same read round that names the list names no card.
      probeCard("card-probe-watch-new", { id: "ok", label: "OK" });
      await heard("infinitary://cards");
      expect(mcp.updates().filter((uri) => uri === card)).toEqual([]);

      await core.dispatch("inf:cards:reply", ["card-probe-watch", "Which one is safer?"]);
      await heard(card);

      core.services.supervisor.cards.hostCards.raiseHostCard({
        id: "card-probe-watch",
        title: "A probe",
        meta: "the app",
        body: "<p>Go ahead now?</p>",
        actions: [{ id: "ok", label: "OK" }],
      });
      await heard(card, 2);

      // The thread line above is a conversation round too, so the reply must bring one more line.
      const conversationLines = mcp
        .updates()
        .filter((uri) => uri === "infinitary://conversation").length;
      core.services.tasks.capture.setAskReply(ask.id, {
        text: "Yes, it passed last night.",
        eligibility: "completed",
      });
      core.services.broadcastEvent({
        type: "firstmate_reply",
        text: "Yes, it passed last night.",
        eligibility: "completed",
        askId: ask.id,
      });
      await heard("infinitary://conversation", conversationLines + 1);

      core.services.tasks.turns.recordReport(task.id, { text: "The crawl passes again." });
      await heard(taskUri);

      expect((await mcp.call("resources/unsubscribe", { uri: card })).result).toEqual({});
      const cardLines = mcp.updates().filter((uri) => uri === card).length;
      const listLines = mcp.updates().filter((uri) => uri === "infinitary://cards").length;
      const talkLines = mcp.updates().filter((uri) => uri === "infinitary://conversation").length;
      core.services.supervisor.cards.hostCards.raiseHostCard({
        id: "card-probe-watch",
        title: "A probe, again",
        meta: "the app",
        body: "<p>Go ahead after all?</p>",
        actions: [{ id: "ok", label: "OK" }],
      });
      await heard("infinitary://cards", listLines + 1);
      // The conversation names the card under its thread line by its title, so a new title changes it.
      await heard("infinitary://conversation", talkLines + 1);
      expect(mcp.updates().filter((uri) => uri === card)).toHaveLength(cardLines);

      // The app restarts while the client runs: what changed meanwhile was never read, so
      // each kept subscription hears an update, and the next change one more.
      const taskLines = mcp.updates().filter((uri) => uri === taskUri).length;
      closeDoor();
      await connection.close();
      core.dispose();
      await catalogRefreshesSettled();
      await boot();
      // Listens failed while the door was closed, each waiting twice as long as
      // the last, up to a minute.
      await heard(taskUri, taskLines + 1, 75_000);
      const afterRestart = mcp.updates().filter((uri) => uri === "infinitary://cards").length;
      probeCard("card-probe-after-restart", { id: "ok", label: "OK" });
      await heard("infinitary://cards", afterRestart + 1);
      expect(mcp.updates().filter((uri) => uri === card)).toHaveLength(cardLines);

      const closing = Date.now();
      mcp.end();
      expect(await mcp.exited).toBe(0);
      expect(Date.now() - closing).toBeLessThan(10_000);
      expect(
        core.services.connector.store
          .subscriptions()
          .filter((one) => one.service === "resource-watcher"),
      ).toEqual([]);
    } finally {
      mcp.close();
    }
  }, 180_000);

  // A launcher killed past its traps (SIGKILL) leaves its listen loop behind,
  // which must end and drop its session's subscriptions.
  it("ends a killed launcher's listen and drops its session's subscriptions", async () => {
    const mcp = client("killed-watcher");
    const kept = () =>
      core.services.connector.store
        .subscriptions()
        .filter((one) => one.service === "killed-watcher");
    try {
      await mcp.call("tools/list");
      allowOnCard("killed-watcher", []);
      expect((await mcp.call("resources/subscribe", { uri: "infinitary://cards" })).result).toEqual(
        {},
      );
      await waitFor(() => listensOf("killed-watcher") >= 1, 20_000);
      expect(kept()).toHaveLength(1);

      mcp.killHard();
      await mcp.exited;
      // A new card answers the listen that was waiting, so its loop looks again.
      probeCard("card-probe-killed", { id: "ok", label: "OK" });
      await waitFor(() => kept().length === 0, 20_000);
      await waitFor(() => listensOf("killed-watcher") === 0, 20_000);
    } finally {
      mcp.close();
    }
  }, 90_000);

  // INA-115's approved plan, the tools table: cards takes open or past and a limit.
  it("lists the cards closed most recently, newest first, with how each ended", async () => {
    const mcp = client("past-reader");
    try {
      await mcp.call("tools/list");
      allowOnCard("past-reader", []);
      probeCard("card-probe-chosen", { id: "ok", label: "Keep it running" });
      core.services.supervisor.cardActions.act("card-probe-chosen", "ok", "chrome", {});
      probeCard("card-probe-withdrawn", { id: "ok", label: "OK" });
      core.services.supervisor.cards.hostCards.withdrawHostCard(
        "card-probe-withdrawn",
        "no longer needed",
      );
      probeCard("card-probe-open", { id: "ok", label: "OK" });

      const past = JSON.parse(
        reading(
          await mcp.call("tools/call", { name: "cards", arguments: { past: true, limit: 3 } }),
        ),
      ).past as { id: string; ended: string; chose?: string; at: string }[];
      // The connect card's Allow ended before both probes; the cards the tests
      // above ended came earlier still, past the limit.
      expect(past.map((one) => [one.id, one.ended, one.chose])).toEqual([
        ["card-probe-withdrawn", "host-withdrawal", undefined],
        ["card-probe-chosen", "chose", "Keep it running"],
        ["card-connector-past-reader", "chose", "Allow"],
      ]);
      expect(past.every((one) => !Number.isNaN(Date.parse(one.at)))).toBe(true);

      const over = await mcp.call("tools/call", {
        name: "cards",
        arguments: { past: true, limit: 81 },
      });
      expect(over.result?.isError).toBe(true);
      expect(reading(over)).toContain("limit");
      const card = JSON.parse(
        reading(await mcp.call("tools/call", { name: "card", arguments: { card: past[1]?.id } })),
      );
      expect(card).toMatchObject({ past: true, card: { ending: { how: "chose" } } });
    } finally {
      mcp.close();
    }
  });

  // INA-115's approved plan, part 1: card_media returns pictures and demo
  // posters as MCP image content and files as resources.
  it("answers a card's picture as an image, a sound as audio, and a recording's piece or a file as an embedded resource", async () => {
    const mcp = client("media-reader");
    try {
      await mcp.call("tools/list");
      allowOnCard("media-reader", []);
      const dir = join(core.paths.crewmatesDir, "task-media", "cards");
      mkdirSync(dir, { recursive: true });
      const keep = (fixture: string, extension: string) => {
        const bytes = readFileSync(fixture);
        const name = `task-media-${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}.${extension}`;
        writeFileSync(join(dir, name), bytes);
        return { name, bytes };
      };
      const picture = keep("tests/fixtures/before-after-pictures/ebb865979007a6c5.png", "png");
      const sound = keep("tests/fixtures/sound/tone.m4a", "m4a");
      const recording = keep("tests/fixtures/demo/moving-box.mp4", "mp4");
      const report = Buffer.from("Nightly crawl: 412 pages, 0 failures.\n");
      const sha256 = createHash("sha256").update(report).digest("hex");
      const fileId = `task-media-${sha256.slice(0, 32)}`;
      writeFileSync(join(dir, `${fileId}.file`), report);
      core.services.supervisor.cards.hostCards.raiseHostCard({
        id: "card-probe-media",
        title: "The crawl's report",
        meta: "the app",
        body: "<p>Here it is.</p>",
        actions: [{ id: "ok", label: "OK" }],
        files: [
          {
            id: fileId,
            name: "crawl-report.txt",
            bytes: report.length,
            sha256,
            path: join(dir, `${fileId}.file`),
          },
        ],
      });
      type Content = {
        type: string;
        mimeType?: string;
        data?: string;
        text?: string;
        resource?: { uri: string; mimeType: string; blob: string };
      };
      const media = async (args: Record<string, unknown>) =>
        (await mcp.call("tools/call", { name: "card_media", arguments: args })).result as {
          content: Content[];
          isError?: boolean;
        };

      const image = await media({ kind: "picture", id: picture.name });
      expect(image.content).toEqual([
        { type: "image", mimeType: "image/png", data: picture.bytes.toString("base64") },
      ]);
      const audio = await media({ kind: "media", id: sound.name });
      expect(audio.content).toEqual([
        { type: "audio", mimeType: "audio/mp4", data: sound.bytes.toString("base64") },
      ]);
      const part = await media({ kind: "media", id: recording.name, length: 4096 });
      expect(part.content).toEqual([
        {
          type: "resource",
          resource: {
            uri: `infinitary://media/${recording.name}`,
            mimeType: "video/mp4",
            blob: recording.bytes.subarray(0, 4096).toString("base64"),
          },
        },
        {
          type: "text",
          text: JSON.stringify({
            size: recording.bytes.length,
            offset: 0,
            length: 4096,
            next: 4096,
          }),
        },
      ]);
      const file = await media({ kind: "file", id: "card-probe-media", name: fileId });
      expect(file.content).toEqual([
        {
          type: "resource",
          resource: {
            uri: `infinitary://card/card-probe-media/file/${fileId}`,
            mimeType: "application/octet-stream",
            blob: report.toString("base64"),
          },
        },
        {
          type: "text",
          text: JSON.stringify({
            name: "crawl-report.txt",
            sha256,
            size: report.length,
            offset: 0,
            length: report.length,
          }),
        },
      ]);
      const unknown = await media({ kind: "picture", id: `task-media-${"0".repeat(32)}.png` });
      expect(unknown.isError).toBe(true);
    } finally {
      mcp.close();
    }
  });
});

// Intent (FORK-481): a program connected through the connector searches and
// reads closed, dropped and past tasks and cards, and finds a task by its key;
// FORK-473's limit keeps a client to its own project.
describe("a connected program's reach into closed and past work", () => {
  it("finds live, merged, dropped and older tasks by key or words, reads each by key, and lists a task's past cards", async () => {
    const tasks = core.services.tasks;
    const older = daysAgo(10, () =>
      seedTask(tasks, { id: "reach-older", title: "Map the old ferry slips", status: "cancelled" }),
    );
    seedTask(tasks, { id: "reach-live", title: "Chart the harbour soundings", status: "running" });
    const shipped = mergedWithCard("reach-merged", "Let programs answer harbour cards");
    seedTask(tasks, {
      id: "reach-dropped",
      title: "Let programs answer harbour cards, first try",
      status: "cancelled",
    });
    // More closed tasks name the older key in their goals than the closed
    // history's search returns, all closed after it.
    for (let n = 0; n < 55; n += 1)
      seedTask(tasks, {
        id: `reach-mention-${n}`,
        title: `Harbour follow-up ${n}`,
        goal: `Carry on from ${older.key}.`,
        status: "cancelled",
      });
    const keyOf = (id: string) => tasks.get(id)?.key ?? id;
    const shown = core.services.taskProtocol.board().tasks.map((one) => one.id);
    expect(shown).toContain("reach-merged");
    expect(shown).not.toContain("reach-older");

    const { mcp, use, read } = await reader("reach-chat");
    try {
      const first = async (words: string) =>
        ((await read("tasks", { search: words })).tasks as Record<string, unknown>[])[0];
      expect(await first(keyOf("reach-merged"))).toEqual({
        key: keyOf("reach-merged"),
        title: "Let programs answer harbour cards",
        status: "done",
        closed_reason: "merged",
      });
      expect(await first(keyOf("reach-dropped"))).toMatchObject({
        key: keyOf("reach-dropped"),
        status: "dropped",
        closed_reason: "cancelled",
      });
      expect(await first(keyOf("reach-live"))).toMatchObject({
        key: keyOf("reach-live"),
        status: "active",
      });
      expect(await first(older.key)).toMatchObject({ key: older.key, status: "dropped" });
      const byWords = (await read("tasks", { search: "answer harbour cards" })).tasks as {
        key: string;
      }[];
      expect(byWords.map((one) => one.key)).toEqual(
        expect.arrayContaining([keyOf("reach-merged"), keyOf("reach-dropped")]),
      );

      expect(await read("task", { key: keyOf("reach-merged").toLowerCase() })).toMatchObject({
        key: keyOf("reach-merged"),
        status: "done",
        closedReason: "merged",
      });
      expect(await read("task", { key: older.key })).toMatchObject({
        key: older.key,
        status: "dropped",
      });
      const unknown = await use("task", { key: "NOPE-404" });
      expect(unknown.refused).toBe(true);
      expect(unknown.text).toContain("No task NOPE-404");

      const listed = await read("cards", { past: true, task: keyOf("reach-merged") });
      expect(listed.cards).toEqual([
        expect.objectContaining({ id: shipped, state: "closed", ending: expect.any(String) }),
      ]);
      const past = await read("card", { card: shipped });
      expect(past.past).toBe(true);
      expect(past.card).toMatchObject({
        id: shipped,
        title: "Let programs answer harbour cards: ready",
      });
    } finally {
      mcp.close();
    }
  }, 120_000);

  it("lets a program limited to one project read that project's past cards closed before the board's week, and nothing of another project's", async () => {
    const tasks = core.services.tasks;
    const harbour = tasks.projects.ensureForRepo({ id: "repo-harbour", name: "harbour" });
    tasks.projects.ensureForRepo({ id: "repo-quay", name: "quay" });
    const mine = daysAgo(10, () =>
      mergedWithCard("client-harbour", "Paint the harbour bollards", "repo-harbour"),
    );
    const theirs = daysAgo(10, () =>
      mergedWithCard("client-quay", "Paint the quay bollards", "repo-quay"),
    );
    const keyOf = (id: string) => tasks.get(id)?.key ?? id;
    const shown = core.services.taskProtocol.board().tasks.map((one) => one.id);
    expect(shown).not.toContain("client-harbour");

    const { mcp, use, read } = await reader("harbour-client");
    try {
      expect(core.services.connector.tick("harbour-client", { project: harbour.id })).toBe(true);
      const listed = (await mcp.call("tools/list")).result?.tools as { name: string }[];
      expect(listed.map((one) => one.name).sort()).toEqual([
        "card",
        "card_media",
        "cards",
        "choose",
        "done",
      ]);

      const past = await read("card", { card: mine });
      expect(past.past).toBe(true);
      expect(past.card).toMatchObject({ id: mine, title: "Paint the harbour bollards: ready" });
      expect(past.card).not.toHaveProperty("taskId");
      const own = await read("cards", { past: true, task: keyOf("client-harbour") });
      expect(own.cards).toEqual([expect.objectContaining({ id: mine, state: "closed" })]);

      const other = await use("card", { card: theirs });
      expect(other).toEqual({ refused: true, text: `No card ${theirs}` });
      const otherTask = await use("cards", { past: true, task: keyOf("client-quay") });
      const noTask = await use("cards", { past: true, task: "NOPE-404" });
      expect(otherTask.refused).toBe(true);
      expect(otherTask.text).toBe(noTask.text.replace("NOPE-404", keyOf("client-quay")));
    } finally {
      mcp.close();
    }
  }, 120_000);
});
