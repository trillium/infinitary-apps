import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Connector } from "./connector";

/**
 * FORK-1269: `task_button` fast_path and leave_fast_path, under the run
 * ability, written through the captain's own `inf:task:fast-path`. The
 * contract's requests are stood in by one table that records what the tool
 * asked; the write itself is proved in `taskFastPath.test.ts`.
 */

let dir: string;
let written: unknown[][];
let fastPathPresses: boolean | undefined;

const task = { id: "t-build", key: "FORK-7", title: "Contacts build", status: "active" };

function open(): Connector {
  const connector = new Connector({
    dataDir: dir,
    host: { note: () => ({}), holds: () => ({ held: [] }) as never },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    switch (channel) {
      case "inf:tasks:keys":
        return (args[0] as string[]).some((key) => key.toUpperCase() === task.key) ? [task] : [];
      case "inf:settings:appearance:get":
        return fastPathPresses === undefined ? {} : { fastPathPresses };
      case "inf:task:fast-path":
        written.push(args);
        return { ok: true, changed: args[1] === true };
      default:
        throw new Error(`unstood channel ${channel}`);
    }
  });
  return connector;
}

const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

async function press(connector: Connector, button: string) {
  const out = JSON.parse(
    await connector.handle(
      "duet",
      rpc(2, "tools/call", { name: "task_button", arguments: { key: "FORK-7", button } }),
    ),
  );
  return out.result ?? out.error;
}

async function allowed(abilities: string[]): Promise<Connector> {
  const connector = open();
  await connector.handle("duet", rpc(1, "tools/list"));
  connector.allow("duet", [
    { name: "abilities", values: abilities, changed: true },
    { name: "grants", values: [], changed: true },
  ]);
  return connector;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-fast-"));
  written = [];
  fastPathPresses = undefined;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("task_button fast_path", () => {
  it("refuses a program without the run ability and writes nothing", async () => {
    const connector = await allowed(["read"]);
    const refused = await press(connector, "fast_path");
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain("was not allowed to run");
    expect(written).toEqual([]);
  });

  it("writes the fast path, and leaving it, for a program with the run ability", async () => {
    const connector = await allowed(["run"]);
    const on = await press(connector, "fast_path");
    expect(JSON.parse(on.content[0].text)).toEqual({ task: "FORK-7", fast_path: "yes" });
    const off = await press(connector, "leave_fast_path");
    expect(JSON.parse(off.content[0].text)).toEqual({ task: "FORK-7", leave_fast_path: "already" });
    expect(written).toEqual([
      ["t-build", true],
      ["t-build", false],
    ]);
  });

  it("refuses both while the Fast path buttons switch is off", async () => {
    fastPathPresses = false;
    const connector = await allowed(["run"]);
    for (const button of ["fast_path", "leave_fast_path"]) {
      const refused = await press(connector, button);
      expect(refused.isError).toBe(true);
      expect(refused.content[0].text).toContain("Fast path buttons");
    }
    expect(written).toEqual([]);
  });
});
