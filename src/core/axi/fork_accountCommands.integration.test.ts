import { type ChildProcessWithoutNullStreams, execFile, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import type { AccountView } from "@shared/accounts";
import { CONNECTOR_ABILITIES, CONSENT_KINDS } from "@shared/connector";
import type { CustomApiConnectResult, CustomApiView } from "@shared/customApi";
import type { AuthNotice, AuthPromptView } from "@shared/providers";
import type { DeviceSignIns } from "@shared/signIns";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bundleAxiProcess } from "../../../tests/helpers/axiProcessBundle";
import { fakeHost, quotaFixture, waitFor } from "../../../tests/helpers/bootedCore";
import { requestDeadlinesOnLoadClock, unitLoadClock } from "../../../tests/helpers/budgets";
import { claimedPort } from "../../../tests/helpers/claimedPort";
import {
  customChatCall,
  customChatText,
  sendCustomStream,
} from "../../../tests/helpers/customApiDialect";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { SETUP_OFF } from "../accounts/fork_accountSetup";
import { startConnection } from "../connection/connection";
import { connectionKeyFile, connectionKeyFolder } from "../connector/fork_accountTools";
import { type Core, startCore } from "../index";
import { INFINITARY_COMMAND } from "../integrations/commandWords";
import { INBOX_ID } from "../integrations/providers/inbox";
import { catalogRefreshesSettled } from "../pi/modelRuntime";
import { forkChildProcess } from "../sql/forkChildProcess";
import { recentToolActivity } from "../toolActivity/toolActivity";
import { CREW_REFUSED, crewChangeRefused, openCommandDoor } from "./commandDoor";

// The core chains real git here and is not about the utility-QoS clamp, so
// what it spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

// Each case runs the launcher, a command process and a connection's checks against a local server.
vi.setConfig({ testTimeout: 30_000 });

/**
 * FORK-383, the captain's words: "I want this sort of stuff to be
 * configurable from the CLI", with "Never put secrets on the command line;
 * read API keys from file path or stdin only. Test output must report
 * exactly where failures happen (e.g., endpoint errors, stray <tool_call>
 * text from Ollama). Results must match UI for account parity", and for a
 * connected program: "I want to say 'hey add the new glimmer endpoint' and
 * it just happens". The task's goal adds "Verify CLI and UI account lists
 * match", which the cases about another computer's accounts, an edit's
 * settings, the preference, the switch and a moved connection's key hold to.
 *
 * These run `infinitary-axi account` for real: the shell launcher in
 * `resources/axi-bin` by `sh` with the system's curl, the local door's
 * pinned TLS, the command process bundled as the app builds it, the whole
 * core, and a model server on this computer that answers a connection's
 * checks the way each case names.
 */

const BIN_DIR = resolve(__dirname, "../../../resources/axi-bin");
const CHECK_RESULT = "FIRSTMATE_CUSTOM_API_OK";
/** What Ollama's /v1 route passed through for qwen3-coder: the chat template's call, as words. */
const CALL_AS_TEXT = `<tool_call>\n{"name": "firstmate_echo", "arguments": {"text": "${CHECK_RESULT}"}}\n</tool_call>`;

type Heard = { path: string; authorization: string | undefined; model: unknown };

let userDataDir: string;
let core: Core;
let connection: ReturnType<typeof startConnection>;
let closeDoor: () => void;
let app: ChildProcessWithoutNullStreams;
let server: Server;
let baseUrl: string;
/** Every request the model server heard, in order. */
const heard: Heard[] = [];
/** The status the model server answers every request with; 200 answers each model's own way. */
let status = 200;
/** The status the model server answers a model's check with, after listing its models as usual. */
let checkStatus = 200;
/** Replies the model server holds until the case lets them go. */
const held: (() => void)[] = [];
let holding = false;
/** How many asks reached the account jobs. */
let jobAsks = 0;
/** The longest one ask of the account jobs waits, when a case shortens it. */
let waitCap: number | undefined;

function answerCheck(model: unknown, transcript: string, response: ServerResponse): void {
  const reply = transcript.includes("data:image/png;base64,")
    ? customChatText("unknown")
    : model === "qwen3-coder:30b"
      ? customChatText(CALL_AS_TEXT)
      : transcript.includes('"role":"tool"')
        ? customChatText(CHECK_RESULT)
        : customChatCall("firstmate_echo", JSON.stringify({ text: CHECK_RESULT }));
  sendCustomStream(response, reply);
}

async function startModelServer(): Promise<void> {
  server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    // Asked of every address to learn whether it is Ollama; this server is not.
    if (request.url?.endsWith("/api/version")) {
      response.writeHead(404);
      response.end();
      return;
    }
    heard.push({
      path: request.url ?? "",
      authorization: request.headers.authorization,
      model: body.model,
    });
    if (status !== 200) {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: { message: "Incorrect API key provided." } }));
      return;
    }
    if (request.method === "GET") {
      if (!request.url?.endsWith("/models")) {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          object: "list",
          data: ["glimmer-1", "glimmer-2", "qwen3-coder:30b"].map((id) => ({
            id,
            object: "model",
          })),
        }),
      );
      return;
    }
    if (checkStatus !== 200) {
      response.writeHead(checkStatus, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: { message: "This key may not use that model." } }));
      return;
    }
    const answer = () => answerCheck(body.model, JSON.stringify(body), response);
    if (holding) held.push(answer);
    else answer();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("the model server did not bind");
  baseUrl = `http://127.0.0.1:${address.port}/v1`;
}

beforeAll(async () => {
  const entry = await bundleAxiProcess();
  userDataDir = scratchDir("infinitary-axi-account-");
  quotaFixture("infinitary-axi-account-quota-");
  process.env.PI_OFFLINE = "1";
  // Three programs as `connector.json` keeps them: one the captain gave admin controls and the
  // account consent, one with admin controls and no consent, and one with neither.
  const program = (name: string, more: Record<string, unknown>) => ({
    name,
    state: "connected",
    abilities: [...CONNECTOR_ABILITIES],
    grants: [...CONSENT_KINDS],
    asked: { abilities: [], grants: [] },
    picks: [],
    channels: {},
    ...more,
  });
  mkdirSync(join(userDataDir, "connector"), { recursive: true });
  writeFileSync(
    join(userDataDir, "connector", "connector.json"),
    JSON.stringify({
      version: 1,
      services: [
        program("duet", { adminControls: true }),
        program("unconsented", {
          adminControls: true,
          grants: CONSENT_KINDS.filter((kind) => kind !== "account"),
        }),
        program("plain", {}),
      ],
    }),
  );
  await startModelServer();
  core = await startCore({ ...fakeHost(userDataDir).host, axiProcess: forkChildProcess(entry) });
  app = spawn("/bin/sh", ["-s"], { stdio: "pipe" });
  const door = openCommandDoor(core, { appPid: app.pid });
  if (!door) throw new Error("the core opened no command process");
  closeDoor = () => door.close();
  connection = startConnection({
    dispatch: core.dispatch,
    events: core.events,
    devices: core.services.devices,
    port: await claimedPort(),
    localDoor: core.paths.localDoorDir,
    command: (request, response) => door.serve(request, response),
  });
  await connection.settled();
  // The inbox's switch is the command's: off, every verb is refused.
  await core.services.integrations.signIn(INBOX_ID);
}, 90_000);

// The door reads who asked from the system's process list within the app's read limit; on a
// loaded computer that limit runs on this test's load clock (captainCommands.test.ts).
beforeEach(() => {
  requestDeadlinesOnLoadClock(unitLoadClock());
  // Counts each ask of the jobs, and lets a case shorten how long one ask waits for news.
  const jobs = core.services.connector.accounts;
  const handle = jobs.handle.bind(jobs);
  vi.spyOn(jobs, "handle").mockImplementation((op, request, limits) => {
    jobAsks += 1;
    return handle(
      waitCap !== undefined && "waitMs" in op ? { ...op, waitMs: waitCap } : op,
      request,
      limits,
    );
  });
});

afterEach(async () => {
  status = 200;
  checkStatus = 200;
  holding = false;
  for (const answer of held.splice(0)) answer();
  waitCap = undefined;
  vi.restoreAllMocks();
  await core.dispatch("inf:connector:account-setup:set", [true]);
  rmSync(connectionKeyFolder(userDataDir), { recursive: true, force: true });
  for (const account of await customs())
    if (account.accountId) await core.dispatch("inf:accounts:remove", [account.accountId]);
  heard.length = 0;
});

afterAll(async () => {
  app?.kill();
  closeDoor?.();
  await connection?.close();
  await core?.dispose();
  await catalogRefreshesSettled();
  server?.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
  delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
});

type Ran = { stdout: string; stderr: string; exitCode: number };

/** The command as a person's own shell runs it: by `sh`, with only a search path and a home. */
function run(args: string[], input = "", env: NodeJS.ProcessEnv = {}): Promise<Ran> {
  return new Promise((done) => {
    const child = execFile(
      "/bin/sh",
      ["-c", `'${join(BIN_DIR, INFINITARY_COMMAND)}' "$@"`, "sh", ...args],
      {
        env: {
          PATH: process.env.PATH ?? "",
          HOME: scratchDir("infinitary-axi-account-home-"),
          INFINITARY_DATA: userDataDir,
          ...env,
        },
      },
      (error, stdout, stderr) =>
        done({
          stdout,
          stderr,
          exitCode: error ? Number((error as { code?: number }).code ?? 1) : 0,
        }),
    );
    // A command that reads no key may end before it takes the input.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

const customs = () =>
  core.dispatch("inf:accounts:custom:list", []) as unknown as Promise<CustomApiView[]>;
const accounts = () => core.dispatch("inf:accounts:list", []) as unknown as Promise<AccountView[]>;

/** The words `account add custom` takes for one connection to the model server. */
const glimmer = (...more: string[]) => [
  "account",
  "add",
  "custom",
  "--name",
  "glimmer",
  "--base-url",
  baseUrl,
  "--allow-http",
  ...more,
];

/** Every line the activity feed kept of the captain's command, with what each printed. */
const feed = () =>
  recentToolActivity()
    .filter((event) => event.kind === "command" && event.tool === INFINITARY_COMMAND)
    .map((event) => `${event.ran}\n${event.returned ?? ""}`);

describe("infinitary-axi account", () => {
  it("adds a connection with its key from standard input, and shows the key nowhere", async () => {
    const key = "sk-glimmer-typed-on-standard-input";
    const added = await run(glimmer("--model", "glimmer-1=65536/16384", "--json", "-"), `${key}\n`);

    expect(added.exitCode, added.stdout).toBe(0);
    const view = JSON.parse(added.stdout) as { state: string; saved: boolean };
    expect(view).toMatchObject({ state: "done", saved: true });
    const [saved] = await customs();
    expect(saved).toMatchObject({ label: "glimmer", baseUrl, keyPresent: true });
    expect(
      saved?.models.map(({ id, context, output, checked }) => [id, context, output, checked]),
    ).toEqual([["glimmer-1", 65536, 16384, true]]);
    // The server took the key on every request, and nothing the command printed or the feed kept holds it.
    expect(heard.length).toBeGreaterThan(0);
    expect(new Set(heard.map((request) => request.authorization))).toEqual(
      new Set([`Bearer ${key}`]),
    );
    expect(added.stdout + added.stderr).not.toContain(key);
    expect(feed().join("\n")).not.toContain(key);
    expect(
      feed().some((line) =>
        line.startsWith(`${INFINITARY_COMMAND} account add custom --name glimmer`),
      ),
    ).toBe(true);
  });

  it("reads the key from the file --key-file names", async () => {
    const file = join(scratchDir("infinitary-axi-account-key-"), "glimmer.key");
    writeFileSync(file, "sk-glimmer-kept-in-a-file\n", { mode: 0o600 });

    const added = await run(glimmer("--model", "glimmer-1=65536/16384", "--key-file", file));

    expect(added.exitCode, added.stdout).toBe(0);
    expect(new Set(heard.map((request) => request.authorization))).toEqual(
      new Set(["Bearer sk-glimmer-kept-in-a-file"]),
    );
    expect(added.stdout).not.toContain("sk-glimmer-kept-in-a-file");
  });

  it("refuses a key typed as a word of the command line, sends nothing and hides the line", async () => {
    const typed = "sk-typed-on-the-command-line";
    const refused = await run(glimmer("--model", "glimmer-1=65536/16384", "--key", typed));

    expect(refused.exitCode).toBe(2);
    expect(heard).toEqual([]);
    expect(await customs()).toEqual([]);
    expect(feed().join("\n")).not.toContain(typed);
    expect(feed().at(-1)).toContain(`${INFINITARY_COMMAND} account add [arguments hidden]`);

    // The flag that carries standard input is the launcher's own: typed, it is refused before the app hears it.
    const lines = feed().length;
    const smuggled = await run(glimmer("--model", "glimmer-1=65536/16384", "--key-stdin", typed));

    expect(smuggled.exitCode).toBe(2);
    expect(smuggled.stdout).toContain("A key is never a word of the command line.");
    expect(feed()).toHaveLength(lines);
    expect(heard).toEqual([]);
    expect(await customs()).toEqual([]);
  });

  it("lists the accounts the window's own requests list, by the same ids and names", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));
    await run([
      "account",
      "add",
      "custom",
      "--name",
      "second",
      "--base-url",
      baseUrl,
      "--allow-http",
      "--model",
      "glimmer-2=32768/8192",
    ]);

    const listed = await run(["account", "list", "--json", "--fields", "id,name,state,address"]);

    expect(listed.exitCode, listed.stdout).toBe(0);
    const rows = (JSON.parse(listed.stdout) as { accounts: Record<string, string>[] }).accounts;
    const shown = await accounts();
    expect(shown).toHaveLength(2);
    // Settings → Intelligence draws its rows from these two requests.
    expect(rows.map((row) => row.id).sort()).toEqual(shown.map((account) => account.id).sort());
    expect(rows.map((row) => [row.name, row.state, row.address]).sort()).toEqual([
      ["glimmer", "connected", baseUrl],
      ["second", "connected", baseUrl],
    ]);
    expect((await customs()).map((custom) => custom.label).sort()).toEqual(["glimmer", "second"]);
  });

  it("lists another computer's own accounts under the name its tab has, shows one, and changes none of them", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));
    const [account] = await accounts();
    const [custom] = await customs();
    if (!account || !custom) throw new Error("the connection was not saved");
    // What a computer that runs work says of its own sign-ins, as the window's read answers it:
    // the views are this app's own of a saved connection, under that computer's ids and name.
    const there: DeviceSignIns = {
      deviceId: "mini",
      name: "Mac mini",
      onThisMac: false,
      reach: "in-reach",
      signIns: {
        providers: [],
        accounts: [{ ...account, id: "acct_on_the_mini", label: "ollama on the mini" }],
        quota: null,
        custom: [{ ...custom, accountId: "acct_on_the_mini", label: "ollama on the mini" }],
      },
    };
    // Another macOS user on the first mate's own Mac joins under that Mac's name; the window's
    // tab for it reads Running as Builder, and results match the window, so the command says so too.
    const asBuilder: DeviceSignIns = {
      deviceId: "builder",
      name: "Mac mini",
      user: "builder",
      onThisMac: true,
      reach: "in-reach",
      signIns: {
        providers: [],
        accounts: [{ ...account, id: "acct_as_builder", label: "shared key" }],
        quota: null,
        custom: [{ ...custom, accountId: "acct_as_builder", label: "shared key" }],
      },
    };
    vi.spyOn(core.services.deviceSignIns, "read").mockReturnValue([there, asBuilder]);

    const listed = await run(["account", "list", "--json", "--fields", "id,computer,name,state"]);
    const table = await run(["account", "list"]);
    const shown = await run(["account", "show", "acct_on_the_mini@mini", "--json"]);
    const shownAsBuilder = await run(["account", "show", "acct_as_builder@builder", "--json"]);
    const edited = await run(["account", "edit", "ollama on the mini", "--pause"]);
    const removed = await run(["account", "remove", "acct_on_the_mini@mini"]);
    const editedAsBuilder = await run(["account", "edit", "shared key", "--pause"]);

    expect(listed.exitCode, listed.stdout).toBe(0);
    expect((JSON.parse(listed.stdout) as { accounts: unknown[] }).accounts).toEqual([
      { id: account.id, computer: "", name: "glimmer", state: "connected" },
      {
        id: "acct_on_the_mini@mini",
        computer: "Mac mini",
        name: "ollama on the mini",
        state: "connected",
      },
      {
        id: "acct_as_builder@builder",
        computer: "Running as Builder",
        name: "shared key",
        state: "connected",
      },
    ]);
    // The computer's column is drawn once an account is on another computer.
    expect(table.stdout).toContain("Mac mini");
    expect(table.stdout).toContain("Running as Builder");
    expect(shown.exitCode, shown.stdout).toBe(0);
    expect(JSON.parse(shown.stdout)).toMatchObject({
      computer: "Mac mini",
      name: "ollama on the mini",
      address: baseUrl,
    });
    expect(JSON.parse(shownAsBuilder.stdout)).toMatchObject({
      computer: "Running as Builder",
      name: "shared key",
    });
    for (const refused of [edited, removed]) {
      expect(refused.exitCode, refused.stdout).toBe(1);
      expect(refused.stdout).toContain(
        "ollama on the mini on Mac mini is an account this command lists and does not change: change it in Settings → Intelligence, under Mac mini",
      );
    }
    expect(editedAsBuilder.exitCode, editedAsBuilder.stdout).toBe(1);
    expect(editedAsBuilder.stdout).toContain(
      "shared key as Builder is an account this command lists and does not change: change it in Settings → Intelligence, under Running as Builder",
    );
    expect(await accounts()).toEqual([account]);
  });

  it("says which other computers are out of reach, and how old what it lists of theirs is", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));
    const [account] = await accounts();
    if (!account) throw new Error("the connection was not saved");
    const saidAt = Date.UTC(2027, 0, 1, 16, 30);
    const computer = (deviceId: string, name: string, more: Partial<DeviceSignIns>) =>
      ({ deviceId, name, onThisMac: false, reach: "in-reach", signIns: null, ...more }) as const;
    const said = {
      providers: [],
      accounts: [{ ...account, id: "acct_on_the_mini", label: "codex on the mini" }],
      quota: null,
      custom: [],
    };
    vi.spyOn(core.services.deviceSignIns, "read").mockReturnValue([
      computer("mini", "Mac mini", { reach: "out-of-reach", signIns: said, asOf: saidAt }),
      // Never heard from since the app started, so nothing of its accounts is there to list.
      computer("macbook", "MacBook Pro", { reach: "reconnecting" }),
      computer("studio", "Mac Studio", {
        signIns: { ...said, accounts: [{ ...account, id: "acct_on_the_studio" }] },
      }),
    ]);

    const listed = await run(["account", "list", "--json"]);
    const table = await run(["account", "list"]);
    const shown = await run(["account", "show", "acct_on_the_mini@mini", "--json"]);
    const inReach = await run(["account", "show", "acct_on_the_studio@studio", "--json"]);

    const old = "out of reach; its accounts are as it last said them at 2027-01-01T16:30:00.000Z";
    expect(listed.exitCode, listed.stdout).toBe(0);
    expect(JSON.parse(listed.stdout).computers_away).toEqual([
      { computer: "Mac mini", state: old },
      {
        computer: "MacBook Pro",
        state:
          "out of reach; it has said nothing of its accounts since Infinitary started, so none are listed",
      },
    ]);
    expect(table.stdout).toContain(old);
    expect(JSON.parse(shown.stdout)).toMatchObject({ computer: "Mac mini", computer_away: old });
    expect(JSON.parse(inReach.stdout).computer_away).toBeUndefined();
  });

  it("leaves the computer's column out while every account is on the first mate's computer", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));

    const table = await run(["account", "list"]);

    expect(table.exitCode, table.stdout).toBe(0);
    expect(table.stdout).toContain("glimmer");
    expect(table.stdout).not.toContain("computer");
  });

  it("names the model and the reply at fault when a model writes its tool call as text", async () => {
    const failed = await run(glimmer("--model", "qwen3-coder:30b=65536/16384", "--json"));

    expect(failed.exitCode).toBe(1);
    const view = JSON.parse(failed.stdout) as { state: string; saved: boolean; failure: unknown };
    expect(view).toMatchObject({ state: "failed", saved: false });
    expect(view.failure).toMatchObject({
      stage: "model-check",
      model: "qwen3-coder:30b",
      category: "incompatible",
      reply: { at: "first-reply", found: "tool-call-as-text" },
      words:
        "qwen3-coder:30b's first reply wrote its tool call as text instead of calling the tool.",
    });
    expect(await customs()).toEqual([]);
  });

  it("names the model list as the stage when the server refuses the key there, and saves nothing", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));
    status = 401;

    const failed = await run(["account", "test", "glimmer", "--json"]);

    expect(failed.exitCode).toBe(1);
    const { failure } = JSON.parse(failed.stdout) as { failure: Record<string, unknown> };
    expect(failure).toMatchObject({ stage: "model-list", category: "key-rejected" });
    // A test changes nothing saved: the connection is still there, as it was checked.
    expect((await customs())[0]).toMatchObject({ label: "glimmer", baseUrl });
  });

  it("names the model, its check as the stage and the server's status when the server refuses that check", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));
    checkStatus = 403;

    const failed = await run(["account", "test", "glimmer", "--json"]);

    expect(failed.exitCode).toBe(1);
    const { failure } = JSON.parse(failed.stdout) as { failure: { words: string } };
    expect(failure).toMatchObject({
      stage: "model-check",
      model: "glimmer-1",
      category: "access-refused",
      status: 403,
    });
    expect(failure.words).toContain("(HTTP 403)");
  });

  it("asks nothing for the other models once the server itself fails, as Save stops there", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384", "--model", "glimmer-2=32768/8192"));
    checkStatus = 500;
    heard.length = 0;

    const failed = await run(["account", "test", "glimmer", "--json"]);

    expect(failed.exitCode).toBe(1);
    expect(JSON.parse(failed.stdout).failure).toMatchObject({
      stage: "model-check",
      model: "glimmer-1",
      category: "server",
    });
    const asked = heard.flatMap((request) =>
      typeof request.model === "string" ? [request.model] : [],
    );
    expect(new Set(asked)).toEqual(new Set(["glimmer-1"]));
  });

  it("says nothing answered when no server listens at the address", async () => {
    const port = await claimedPort();
    const failed = await run([
      "account",
      "add",
      "custom",
      "--name",
      "nobody",
      "--base-url",
      `http://127.0.0.1:${port}/v1`,
      "--allow-http",
      "--model",
      "glimmer-1=65536/16384",
      "--json",
    ]);

    expect(failed.exitCode).toBe(1);
    const { failure } = JSON.parse(failed.stdout) as { failure: Record<string, unknown> };
    expect(failure).toMatchObject({
      category: "network",
      words: `Nothing answered at 127.0.0.1:${port}: no server is listening there, or this computer cannot reach it.`,
    });
    expect(await customs()).toEqual([]);
  });

  it("refuses plain http until --allow-http approves it, before anything is sent", async () => {
    const refused = await run([
      "account",
      "add",
      "custom",
      "--name",
      "glimmer",
      "--base-url",
      baseUrl,
      "--model",
      "glimmer-1=65536/16384",
      "--json",
    ]);

    expect(refused.exitCode).toBe(1);
    expect(JSON.parse(refused.stdout).failure).toMatchObject({
      stage: "address",
      category: "plain-http",
    });
    expect(heard).toEqual([]);
  });

  it("tests every model of a saved connection now, a kept check too, and changes nothing", async () => {
    // Saved paused through the window's own requests, the one way a saved connection holds a
    // model with no check: glimmer-1's check counts, glimmer-2 has none. A connection whose
    // every check counts is checked whole by the owner anyway, so only this one tells.
    const connected = (await core.dispatch("inf:accounts:custom:connect", [
      {
        label: "glimmer",
        baseUrl,
        protocol: "openai-completions",
        key: "",
        noKey: true,
        headers: [],
        approvedDestination: baseUrl,
        unencryptedLocalApproved: true,
        allowStorageDefault: false,
        storageApproved: false,
        models: [
          { id: "glimmer-1", context: 65536, output: 16384 },
          { id: "glimmer-2", context: 32768, output: 8192 },
        ],
      },
    ])) as unknown as CustomApiConnectResult;
    const draftId = connected.view?.draftId ?? "";
    await core.dispatch("inf:accounts:custom:check", [draftId, "glimmer-1"]);
    await core.dispatch("inf:accounts:custom:save", [draftId, true]);
    const before = await customs();
    expect(before[0]?.models.map((model) => [model.id, model.checked])).toEqual([
      ["glimmer-1", true],
      ["glimmer-2", false],
    ]);
    heard.length = 0;

    const tested = await run(["account", "test", "glimmer", "--json"]);

    expect(tested.exitCode, tested.stdout).toBe(0);
    expect(JSON.parse(tested.stdout)).toMatchObject({ state: "done", saved: false });
    const asked = heard.flatMap((request) =>
      typeof request.model === "string" ? [request.model] : [],
    );
    expect(new Set(asked)).toEqual(new Set(["glimmer-1", "glimmer-2"]));
    expect(await customs()).toEqual(before);
  });

  it("says what an edit set before a later setting of it was refused", async () => {
    // Saved paused with a model no check has passed, the one way a resume is refused.
    const connected = (await core.dispatch("inf:accounts:custom:connect", [
      {
        label: "glimmer",
        baseUrl,
        protocol: "openai-completions",
        key: "",
        noKey: true,
        headers: [],
        approvedDestination: baseUrl,
        unencryptedLocalApproved: true,
        allowStorageDefault: false,
        storageApproved: false,
        models: [{ id: "glimmer-1", context: 65536, output: 16384 }],
      },
    ])) as unknown as CustomApiConnectResult;
    await core.dispatch("inf:accounts:custom:save", [connected.view?.draftId ?? "", true]);

    const edited = await run(["account", "edit", "glimmer", "--name", "renamed", "--resume"]);
    const alone = await run(["account", "edit", "renamed", "--resume"]);

    expect(edited.exitCode, edited.stdout).toBe(1);
    expect(edited.stdout).toContain(
      "This edit was set in part. Set: renamed renamed. Refused, with nothing after it set: Check the saved models before resuming.",
    );
    expect((await customs())[0]).toMatchObject({ label: "renamed", enabled: false });
    // With nothing set before it, a refusal is the whole answer.
    expect(alone.exitCode, alone.stdout).toBe(1);
    expect(alone.stdout).toContain("Check the saved models before resuming.");
    expect(alone.stdout).not.toContain("set in part");
  });

  it("edits a connection in place: its name, a second model, a pause, and removes it", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));
    const id = (await customs())[0]?.accountId;

    const edited = await run([
      "account",
      "edit",
      "glimmer",
      "--name",
      "glimmer two",
      "--model",
      "glimmer-2=32768/8192",
      "--pause",
    ]);

    expect(edited.exitCode, edited.stdout).toBe(0);
    const [after] = await customs();
    expect(after).toMatchObject({ accountId: id, label: "glimmer two", enabled: false });
    expect(after?.models.map((model) => [model.id, model.context, model.output])).toEqual([
      ["glimmer-1", 65536, 16384],
      ["glimmer-2", 32768, 8192],
    ]);

    const removed = await run(["account", "remove", "glimmer two"]);

    expect(removed.exitCode, removed.stdout).toBe(0);
    expect(await customs()).toEqual([]);
    expect(await accounts()).toEqual([]);
  });

  it("sets a pause given beside a connection change once the save is done, though its checks outlast the first answer", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));
    const id = (await customs())[0]?.accountId;
    holding = true;
    // Each ask answers after 200 ms, so the held check outlasts several.
    waitCap = 200;
    jobAsks = 0;

    const editing = run([
      "account",
      "edit",
      "glimmer",
      "--model",
      "glimmer-2=32768/8192",
      "--pause",
      "--json",
    ]);
    await waitFor(() => held.length > 0 && jobAsks >= 3, 20_000);
    // Nothing is set while the change is unsaved: a failed check would change nothing.
    expect((await customs())[0]).toMatchObject({ accountId: id, enabled: true });
    holding = false;
    for (const answer of held.splice(0)) answer();
    const edited = await editing;

    expect(edited.exitCode, edited.stdout).toBe(0);
    expect(JSON.parse(edited.stdout)).toMatchObject({
      state: "done",
      saved: true,
      applied: ["paused"],
    });
    const [after] = await customs();
    expect(after).toMatchObject({ accountId: id, enabled: false });
    expect(after?.models.map((model) => model.id)).toEqual(["glimmer-1", "glimmer-2"]);
  });

  it("sets a pause given beside an address change on the connection that change saved", async () => {
    const file = join(scratchDir("infinitary-axi-account-key-"), "glimmer.key");
    writeFileSync(file, "sk-glimmer-kept-in-a-file\n", { mode: 0o600 });
    await run(glimmer("--model", "glimmer-1=65536/16384", "--key-file", file));
    const old = (await customs())[0]?.accountId;
    const moved = baseUrl.replace("/v1", "/moved/v1");

    const edited = await run([
      "account",
      "edit",
      "glimmer",
      "--name",
      "glimmer moved",
      "--base-url",
      moved,
      "--allow-http",
      "--key-file",
      file,
      "--pause",
      "--json",
    ]);

    expect(edited.exitCode, edited.stdout).toBe(0);
    const view = JSON.parse(edited.stdout) as {
      connection: { account: string };
      savedBeside: string;
    };
    expect(view).toMatchObject({ state: "done", saved: true, applied: ["paused"] });
    expect(view.savedBeside).toBe(old);
    expect(view.connection.account).not.toBe(old);
    const byId = new Map((await customs()).map((custom) => [custom.accountId, custom]));
    expect(byId.get(view.connection.account)).toMatchObject({
      label: "glimmer moved",
      baseUrl: moved,
      enabled: false,
    });
    // The connection at the old address stays as it was, and is not the one paused.
    expect(byId.get(old)).toMatchObject({ label: "glimmer", baseUrl, enabled: true });
  });

  it("leaves the old connection its preference when --no-prefer goes with an address change", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));
    await run(["account", "edit", "glimmer", "--prefer"]);
    const old = (await customs())[0]?.accountId;
    const moved = baseUrl.replace("/v1", "/moved/v1");

    const edited = await run([
      "account",
      "edit",
      "glimmer",
      "--name",
      "glimmer moved",
      "--base-url",
      moved,
      "--allow-http",
      "--no-prefer",
      "--json",
    ]);

    // The new connection starts with no preference, so the save is the whole answer.
    expect(edited.exitCode, edited.stdout).toBe(0);
    expect(JSON.parse(edited.stdout)).toMatchObject({ state: "done", saved: true });
    const pinned = new Map((await accounts()).map((account) => [account.id, account.pinned]));
    expect(pinned.get(old ?? "")).toBe(true);
    expect([...pinned.values()].filter(Boolean)).toHaveLength(1);
  });

  it("says a connection moved to another address needs its key again, before anything is sent there", async () => {
    const file = join(scratchDir("infinitary-axi-account-key-"), "glimmer.key");
    writeFileSync(file, "sk-glimmer-kept-in-a-file\n", { mode: 0o600 });
    await run(glimmer("--model", "glimmer-1=65536/16384", "--key-file", file));
    const before = await customs();
    const moved = baseUrl.replace("/v1", "/moved/v1");
    heard.length = 0;

    const failed = await run([
      "account",
      "edit",
      "glimmer",
      "--base-url",
      moved,
      "--allow-http",
      "--json",
    ]);

    expect(failed.exitCode, failed.stdout).toBe(1);
    const view = JSON.parse(failed.stdout) as { failure: { words: string; category?: string } };
    expect(view).toMatchObject({ state: "failed", saved: false, failure: { stage: "address" } });
    expect(view.failure.words).toBe(
      `A saved key is never sent to another address, and ${moved} is one: give the key again with --key-file <path> or a last -, or --no-key to send none. Nothing was sent.`,
    );
    expect(view.failure.category).toBeUndefined();
    expect(heard).toEqual([]);
    expect(await customs()).toEqual(before);
  });

  it("clears a preference only from the account that holds it", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));
    const pinned = async () => (await accounts())[0]?.pinned;

    const refused = await run(["account", "edit", "glimmer", "--no-prefer"]);

    expect(refused.exitCode, refused.stdout).toBe(2);
    expect(refused.stdout).toContain(
      "glimmer does not hold the preference, so there is none to clear; nothing changed",
    );

    const preferred = await run(["account", "edit", "glimmer", "--prefer"]);

    expect(preferred.exitCode, preferred.stdout).toBe(0);
    expect(preferred.stdout).toContain("preferred for crew work");
    expect(await pinned()).toBe(true);

    const cleared = await run(["account", "edit", "glimmer", "--no-prefer"]);

    expect(cleared.exitCode, cleared.stdout).toBe(0);
    expect(await pinned()).toBe(false);
  });

  it("reads on by itself until checks that outlast one answer end", async () => {
    holding = true;
    // Each ask answers after 200 ms, so the held check outlasts several.
    waitCap = 200;
    jobAsks = 0;
    const adding = run(glimmer("--model", "glimmer-1=65536/16384", "--json"));
    await waitFor(() => held.length > 0 && jobAsks >= 3, 20_000);
    holding = false;
    for (const answer of held.splice(0)) answer();

    const added = await adding;

    expect(added.exitCode, added.stdout).toBe(0);
    // Only the last answer is printed, without the line the launcher reads on from.
    expect(JSON.parse(added.stdout)).toMatchObject({ state: "done", saved: true });
    expect(added.stderr).toMatch(/Still checking, as job [0-9a-f]+\./);
  });

  it("refuses a crew program, even one the captain lets run the command", async () => {
    // A task's shell carries a task's key, and the launcher says so to the door.
    const asCrew = { INFINITARY_AXI_KEY: join(userDataDir, "no-task-key") };
    const words = glimmer("--model", "glimmer-1=65536/16384");

    const unlet = await run(words, "", asCrew);
    await core.dispatch("inf:integrations:command-crew:set", [true], { kind: "captain" });
    const refused = await run(words, "", asCrew).finally(() =>
      core.dispatch("inf:integrations:command-crew:set", [false], { kind: "captain" }),
    );

    expect(unlet.exitCode).toBe(1);
    expect(unlet.stdout).toContain(CREW_REFUSED);
    expect(refused.exitCode).toBe(1);
    expect(refused.stdout).toContain(crewChangeRefused("inf:connector:account-setup"));
    expect(heard).toEqual([]);
    expect(await customs()).toEqual([]);
  });

  it("is refused while its switch in Settings is off, and still lists", async () => {
    await core.dispatch("inf:connector:account-setup:set", [false]);

    const refused = await run(glimmer("--model", "glimmer-1=65536/16384"));
    const listed = await run(["account", "list"]);

    expect(refused.exitCode).toBe(1);
    expect(refused.stdout).toContain(SETUP_OFF);
    expect(heard).toEqual([]);
    expect(listed.exitCode, listed.stdout).toBe(0);
  });

  it("changes, tests and removes no account while the switch is off", async () => {
    await run(glimmer("--model", "glimmer-1=65536/16384"));
    const before = await customs();
    heard.length = 0;
    await core.dispatch("inf:connector:account-setup:set", [false]);

    const refusals = [
      await run(["account", "edit", "glimmer", "--pause"]),
      await run(["account", "edit", "glimmer", "--name", "renamed"]),
      await run(["account", "edit", "glimmer", "--prefer", "--budget", "20/month"]),
      await run(["account", "test", "glimmer"]),
      await run(["account", "remove", "glimmer"]),
    ];

    for (const refused of refusals) {
      expect(refused.exitCode, refused.stdout).toBe(1);
      expect(refused.stdout).toContain(SETUP_OFF);
    }
    expect(heard).toEqual([]);
    expect(await customs()).toEqual(before);
    expect((await accounts())[0]).toMatchObject({ enabled: true, pinned: false });
    expect((await accounts())[0]?.budget).toBeUndefined();
  });

  it("still reads and stops a job that was running when the switch went off", async () => {
    holding = true;
    // The window's own request starts the job and answers at once, with its id.
    const started = (await core.dispatch("inf:connector:account-setup", [
      {
        do: "start",
        waitMs: 0,
        ask: {
          kind: "add",
          name: "glimmer",
          baseUrl,
          protocol: "openai-completions",
          models: [{ id: "glimmer-1", context: 65536, output: 16384 }],
          allowHttp: true,
        },
      },
    ])) as unknown as { view: { job: string } };
    await waitFor(() => held.length > 0, 20_000);
    await core.dispatch("inf:connector:account-setup:set", [false]);

    const cancelled = await run(["account", "cancel", started.view.job]);
    holding = false;
    for (const answer of held.splice(0)) answer();
    const read = await run(["account", "wait", started.view.job, "--json"]);

    expect(cancelled.exitCode, cancelled.stdout).toBe(0);
    expect(cancelled.stdout).not.toContain(SETUP_OFF);
    expect(JSON.parse(read.stdout)).toMatchObject({ state: "stopped" });
    expect(await customs()).toEqual([]);
  });
});

/**
 * A provider's own sign-in needs the provider, so each case stands in for it
 * at the computer port's `add`, the one place a sign-in starts, and drives
 * the steps that provider asks through the app's own prompt bridge.
 */
describe("infinitary-axi account add <provider>", () => {
  type Auth = {
    prompt: (prompt: AuthPromptView) => Promise<string>;
    notify: (notice: AuthNotice) => void;
  };
  type Bridge = { stoppable: <T>(work: (auth: Auth) => Promise<T>) => Promise<T> };

  /** Stands in for the provider's sign-in; answers what each step was told. */
  function provider(steps: (auth: Auth, providerId: string) => Promise<void>) {
    const real = core.services.computerPort.at.bind(core.services.computerPort);
    const started: { providerId: string; type: string }[] = [];
    vi.spyOn(core.services.computerPort, "at").mockImplementation((id) => {
      const port = real(id);
      return {
        ...port,
        signIns: {
          ...port.signIns,
          add: (async (providerId: string, type: string, _options: unknown, bridge: Bridge) => {
            started.push({ providerId, type });
            await bridge.stoppable((auth) => steps(auth, providerId));
            return {
              id: `acct_${providerId}`,
              providerId,
              label: providerId,
              kind: type === "api_key" ? "api_key" : "subscription",
              connected: true,
              enabled: true,
            };
          }) as never,
        },
      };
    });
    return started;
  }

  it("answers a key provider's key step from standard input, once", async () => {
    const told: string[] = [];
    const started = provider(async (auth, providerId) => {
      told.push(
        await auth.prompt({
          promptId: "",
          providerId,
          kind: "secret",
          message: "Paste your OpenRouter API key",
        }),
      );
    });

    const added = await run(
      ["account", "add", "openrouter", "--json", "-"],
      "sk-or-v1-from-stdin\n",
    );

    expect(added.exitCode, added.stdout).toBe(0);
    expect(started).toEqual([{ providerId: "openrouter", type: "api_key" }]);
    expect(told).toEqual(["sk-or-v1-from-stdin"]);
    expect(JSON.parse(added.stdout)).toMatchObject({
      state: "done",
      signIn: { account: { id: "acct_openrouter" } },
    });
    expect(added.stdout).not.toContain("sk-or-v1-from-stdin");
    expect(feed().join("\n")).not.toContain("sk-or-v1-from-stdin");
  });

  it("gives each of three sign-ins of one provider at once its own key, the window's typed one among them", async () => {
    const told: string[] = [];
    let ask = () => {};
    const all = new Promise<void>((done) => {
      ask = done;
    });
    const started = provider(async (auth, providerId) => {
      const mine = started.length - 1;
      // No step is asked until all three run, so each job is there to hear the others' steps.
      await all;
      told[mine] = await auth.prompt({
        promptId: "",
        providerId,
        kind: "secret",
        message: "Paste your OpenRouter API key",
      });
    });
    const asked: string[] = [];
    const off = core.events.subscribe((channel, payload) => {
      if (channel === "inf:auth:prompt") asked.push((payload as AuthPromptView).promptId);
    });
    const job = (key: string) =>
      core.dispatch("inf:connector:account-setup", [
        {
          do: "start",
          waitMs: 0,
          ask: { kind: "sign-in", provider: "openrouter", key, answers: [] },
        },
      ]) as unknown as Promise<{ view: { job: string } }>;

    const typed = core.dispatch("inf:accounts:add", ["openrouter", "api_key"]);
    await waitFor(() => started.length === 1, 10_000);
    const first = await job("sk-or-first");
    await waitFor(() => started.length === 2, 10_000);
    const second = await job("sk-or-second");
    await waitFor(() => started.length === 3, 10_000);
    ask();
    await waitFor(() => asked.length === 3, 10_000);
    const ended = await Promise.all(
      [first, second].map((one) => run(["account", "wait", one.view.job, "--json"])),
    );
    // The window's own step still waits for the person once both jobs are done.
    expect(told[0]).toBeUndefined();
    await core.dispatch("inf:auth:prompt-reply", [asked[0] ?? "", "sk-or-typed-in-the-window"]);
    await typed;
    off();

    expect(ended.map((one) => JSON.parse(one.stdout).state)).toEqual(["done", "done"]);
    expect(told).toEqual(["sk-or-typed-in-the-window", "sk-or-first", "sk-or-second"]);
  });

  it("answers Amazon Bedrock's steps in order from --answer, and its key from the key's file", async () => {
    const told: string[] = [];
    const started = provider(async (auth, providerId) => {
      const ask = (prompt: Omit<AuthPromptView, "promptId" | "providerId">) =>
        auth.prompt({ promptId: "", providerId, ...prompt }).then((value) => told.push(value));
      await ask({
        kind: "select",
        message: "How does this computer sign in to AWS?",
        options: [
          { id: "profile", label: "An AWS profile" },
          { id: "key", label: "A Bedrock API key" },
          { id: "none", label: "The computer's own role" },
        ],
      });
      await ask({ kind: "text", message: "AWS region" });
      await ask({ kind: "secret", message: "Bedrock API key" });
    });
    const file = join(scratchDir("infinitary-axi-account-key-"), "bedrock.key");
    writeFileSync(file, "bedrock-api-key-in-a-file\n", { mode: 0o600 });

    const added = await run([
      "account",
      "add",
      "bedrock",
      "--answer",
      "A Bedrock API key",
      "--answer",
      "us-west-2",
      "--key-file",
      file,
    ]);

    expect(added.exitCode, added.stdout).toBe(0);
    expect(started).toEqual([{ providerId: "amazon-bedrock", type: "api_key" }]);
    expect(told).toEqual(["key", "us-west-2", "bedrock-api-key-in-a-file"]);
  });

  it("prints a subscription's sign-in link, waits, refuses the code typed as a word and takes it from standard input", async () => {
    const told: string[] = [];
    provider(async (auth, providerId) => {
      auth.notify({
        providerId,
        kind: "auth_url",
        message: "Open the link to sign in",
        url: "https://auth.openai.com/oauth/authorize?state=stand-in",
      });
      told.push(
        await auth.prompt({
          promptId: "",
          providerId,
          kind: "manual_code",
          message: "Paste the code the page shows",
        }),
      );
    });

    const started = await run(["account", "add", "codex", "--json"]);

    expect(started.exitCode, started.stdout).toBe(0);
    const waiting = JSON.parse(started.stdout) as {
      job: string;
      state: string;
      signIn: { link: string; prompt: { kind: string } };
    };
    expect(waiting).toMatchObject({
      state: "waiting",
      signIn: {
        link: "https://auth.openai.com/oauth/authorize?state=stand-in",
        prompt: { kind: "manual_code" },
      },
    });

    // Typed as a word it would stay in the shell's history: refused, and the step keeps waiting.
    const typed = await run(["account", "answer", waiting.job, "--value", "code-typed-as-a-word"]);

    expect(typed.exitCode, typed.stdout).toBe(2);
    expect(typed.stdout).toContain(
      "This step takes a pasted code, which is never a word of the command line: answer it with --key-file <path>, or a last - for standard input",
    );
    expect(told).toEqual([]);

    const answered = await run(
      ["account", "answer", waiting.job, "--json", "-"],
      "code-from-the-page\n",
    );

    expect(answered.exitCode, answered.stdout).toBe(0);
    expect(told).toEqual(["code-from-the-page"]);
    expect(JSON.parse(answered.stdout)).toMatchObject({
      state: "done",
      signIn: { account: { id: "acct_openai-codex" } },
    });
    expect(feed().join("\n")).not.toContain("code-from-the-page");
  });

  it("names every provider type the Add account row offers", async () => {
    const listed = await run(["account", "providers", "--json"]);

    expect(listed.exitCode, listed.stdout).toBe(0);
    const ids = (JSON.parse(listed.stdout) as { providers: { id: string }[] }).providers.map(
      (row) => row.id,
    );
    const offered = (
      (await core.dispatch("inf:auth:providers", [])) as unknown as { id: string }[]
    ).map((each) => each.id);
    expect(ids).toEqual([...offered, "custom"]);
    // The types the ask names: codex, grok, claude, kimi, copilot, opencodego, openrouter, Bedrock.
    expect(ids).toEqual(
      expect.arrayContaining([
        "openai-codex",
        "xai",
        "anthropic-claude",
        "kimi-coding",
        "github-copilot",
        "opencode-go",
        "openrouter",
        "amazon-bedrock",
      ]),
    );
  });
});

describe("a connected program's add_connection", () => {
  const call = (program: string, input: Record<string, unknown>) =>
    core.services.connector.tools.call(program, "add_connection", input) as Promise<
      Record<string, unknown>
    >;
  const words = "hey add the new glimmer endpoint";
  const asked = () => ({
    name: "glimmer",
    base_url: baseUrl,
    models: [{ id: "glimmer-1", context: 65536, max_output: 16384 }],
    allow_http: true,
    words,
  });

  it("adds and approves a connection on the captain's words, with no step in Settings", async () => {
    const answer = await call("duet", asked());

    expect(answer).toMatchObject({ state: "done", saved: true });
    expect((await customs())[0]).toMatchObject({ label: "glimmer", baseUrl, noKey: true });
    const record = readFileSync(join(userDataDir, "connector", "admin-record.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(record.at(-1)).toMatchObject({
      did: "add_connection",
      program: "duet",
      name: "glimmer",
      address: baseUrl,
      words,
    });
  });

  it("sends only the key the captain filed under the server's own host name", async () => {
    status = 401;
    const unkeyed = await call("duet", asked());
    const file = connectionKeyFile(connectionKeyFolder(userDataDir), baseUrl);
    expect(file).toBe(join(userDataDir, "connection-keys", "127.0.0.1.key"));
    expect(unkeyed).toMatchObject({ state: "failed", failure: { category: "key-rejected" } });
    expect(String(unkeyed.key)).toContain(file);
    expect(heard.every((request) => request.authorization === undefined)).toBe(true);

    status = 200;
    heard.length = 0;
    mkdirSync(connectionKeyFolder(userDataDir), { recursive: true });
    writeFileSync(file ?? "", "sk-glimmer-for-this-host\n", { mode: 0o600 });
    // A key filed for another host stays where it is, whatever address the program names.
    writeFileSync(
      join(connectionKeyFolder(userDataDir), "api.anthropic.com.key"),
      "sk-ant-for-another-host\n",
    );
    const answer = await call("duet", asked());

    expect(answer).toMatchObject({ state: "done", saved: true });
    expect(new Set(heard.map((request) => request.authorization))).toEqual(
      new Set(["Bearer sk-glimmer-for-this-host"]),
    );
    expect(JSON.stringify(answer)).not.toContain("sk-glimmer-for-this-host");
    // The tool takes no key and names no file: its schema refuses both.
    await expect(call("duet", { ...asked(), key_file: "api.anthropic.com.key" })).rejects.toThrow();
    await expect(call("duet", { ...asked(), key: "sk-passed-by-the-program" })).rejects.toThrow();
  });

  it("is not served to a program without admin controls, and is refused without the account consent", async () => {
    await expect(call("plain", asked())).rejects.toThrow(/not allowed/);
    await expect(call("unconsented", asked())).rejects.toThrow(
      "Nothing was added. unconsented lacks the account consent this needs.",
    );
    expect(heard).toEqual([]);
    expect(await customs()).toEqual([]);
  });

  it("never sends plain http to the public internet, whatever the program approves", async () => {
    // 3ffe::/16 is the retired 6bone range: public by the app's classes, and allocated to nobody.
    const answer = await call("duet", { ...asked(), base_url: "http://[3ffe::1]/v1" });

    expect(answer).toMatchObject({
      state: "failed",
      saved: false,
      failure: { stage: "address", category: "plain-http" },
    });
    expect(await customs()).toEqual([]);
  });

  it("is refused while the switch in Settings is off", async () => {
    await core.dispatch("inf:connector:account-setup:set", [false]);

    await expect(call("duet", asked())).rejects.toThrow(SETUP_OFF);
    expect(heard).toEqual([]);
  });
});
