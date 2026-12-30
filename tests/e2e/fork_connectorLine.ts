import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import * as m from "../../src/shared/i18n/messages.generated";
import { INBOX_WORDS } from "../../src/shared/integrations";
import type { LaunchedApp } from "./launch";
import { settingsSection } from "./settings";
import { expectNoCard, showCard, shownEntry } from "./stack";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * A connected program's own line, for a journey that calls the connector's
 * tools from a shell as that program would (docs/connector.md, "How a line
 * travels"): the command Settings shows, run by `/bin/sh` with one JSON-RPC
 * line, against the launched app's scratch data folder.
 */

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

type ToolResult = { isError?: boolean; content: { text: string }[] };

export type ProgramLine = {
  /** One JSON-RPC line the program sends, as `infinitary-axi mcp` passes it to `mcp-call`. */
  rpc: (method: string, params: object) => Promise<Record<string, unknown>>;
  /** A tool's answer, as the program reads it. */
  tool: <T = Record<string, unknown>>(name: string, args: object) => Promise<T>;
  /** The words a tool refuses a call in. */
  refused: (name: string, args: object) => Promise<string>;
};

/** Single quotes survive the shell's own single-quoted argument. */
const quoted = (sent: string) => `'${sent.replaceAll("'", "'\\''")}'`;

export function programLine(line: string, service: string): ProgramLine {
  let id = 0;
  const rpc = async (method: string, params: object) => {
    id += 1;
    const sent = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    return JSON.parse(await run(line, ["mcp-call", service, quoted(sent)])) as Record<
      string,
      unknown
    >;
  };
  const call = async (name: string, args: object) =>
    (await rpc("tools/call", { name, arguments: args })).result as ToolResult;
  return {
    rpc,
    tool: async <T>(name: string, args: object) => {
      const result = await call(name, args);
      expect(result.isError, result.content[0]?.text).toBeFalsy();
      return JSON.parse(result.content[0]?.text ?? "null") as T;
    },
    refused: async (name, args) => {
      const result = await call(name, args);
      expect(result.isError, result.content[0]?.text).toBe(true);
      return result.content[0]?.text ?? "";
    },
  };
}

/**
 * Links the command the way Settings does and allows `service` on its
 * connect card; answers the program's line. The launch names the folder the
 * link goes into (`INFINITARY_INBOX_LINK_DIR`), never the real one.
 */
export async function connectProgram(
  home: LaunchedApp,
  service: string,
  linkDir: string,
): Promise<ProgramLine> {
  const { app, page } = home;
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
  await pressKey(page.locator("body"), "Escape");

  const program = programLine(line, service);
  // The program's first call raises its connect card; the captain allows what it asked.
  await program.rpc("tools/list", {});
  const connect = m.settingsConnectorCardTitle({ service });
  await showCard(page, connect);
  const allow = shownEntry(page).getByRole("button", {
    name: m.settingsConnectorCardAllow(),
    exact: true,
  });
  await pressKey(allow, "Enter");
  await expectNoCard(page, connect);
  return program;
}
