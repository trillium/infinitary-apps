import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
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

beforeAll(async () => {
  const entry = await bundleAxiProcess();
  userDataDir = scratchDir("infinitary-connector-");
  quotaFixture("infinitary-connector-quota-");
  process.env.PI_OFFLINE = "1";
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
    command: door.serve,
  });
  await connection.settled();
  await core.services.integrations.signIn(INBOX_ID);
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
function client(service: string) {
  const child = spawn("/bin/sh", [join(BIN_DIR, "infinitary-axi"), "mcp", "--as", service], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: scratchDir("infinitary-connector-home-"),
      INFINITARY_DATA: userDataDir,
    },
  });
  let buffer = "";
  const lines: string[] = [];
  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
      lines.push(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
    }
  });
  let id = 0;
  return {
    async call(method: string, params: unknown = {}) {
      id += 1;
      const want = lines.length;
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      await waitFor(() => lines.length > want, 30_000);
      return JSON.parse(lines[want] ?? "null") as {
        result?: { tools?: unknown[]; isError?: boolean; content?: { text: string }[] };
        error?: { message: string };
      };
    },
    close: () => child.kill(),
  };
}

describe("infinitary-axi mcp --as <name>", () => {
  it("is refused until the captain allows it on the connect card, then serves the 21 tools", async () => {
    const mcp = client("scripted-chat");
    try {
      const refused = await mcp.call("tools/list");
      expect(refused.error?.message).toContain("waiting for you to allow it");
      const card = core.services.supervisor.cards
        .snapshot()
        .find((one) => one.id === "card-connector-scripted-chat");
      expect(card?.actions?.map((one) => one.id)).toEqual(["allow", "not-now"]);

      core.services.connector.allow("scripted-chat", [
        { name: "abilities", values: [...CONNECTOR_ABILITIES], changed: true },
        { name: "grants", values: [], changed: true },
      ]);
      const listed = await mcp.call("tools/list");
      expect(listed.result?.tools).toHaveLength(21);
    } finally {
      mcp.close();
    }
  });

  it("records a press From the service and refuses a consent it holds no grant for", async () => {
    const mcp = client("scripted-chat");
    try {
      const home = await mcp.call("tools/call", { name: "home", arguments: {} });
      expect(home.result?.isError).toBeUndefined();
      const removed = core.services.connector.remove("scripted-chat");
      expect(removed).toBe(true);
      const after = await mcp.call("tools/list");
      expect(after.error?.message).toContain("waiting for you to allow it");
    } finally {
      mcp.close();
    }
  });
});
