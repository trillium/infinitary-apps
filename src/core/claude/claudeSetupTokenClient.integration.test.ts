import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sdkBundledClaudeClient } from "../../../tests/e2e/mockClaudeClient";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { resolveClaudeExecutable } from "./claudeCli";
import { CLIENT_TOKEN_DESCRIPTOR, claudeClientSpawn } from "./claudeClientProcess";

vi.setConfig({ testTimeout: 30_000 });

/**
 * A setup token reaches the Claude client on descriptor 3 and is the Bearer
 * credential it sends, and an empty descriptor leaves it signed out. The claim
 * rests on the client, so the client runs here (the installed one, else the
 * SDK's own), started by the same spawn the session uses.
 */

const TOKEN = "sk-ant-oat01-stand-in-for-the-descriptor";

let server: Server;
let base = "";
const seen: string[] = [];

beforeAll(async () => {
  server = createServer((request, response) => {
    // The client's startup probe sends none; only a message request carries the credential.
    if (request.url?.startsWith("/v1/messages")) seen.push(request.headers.authorization ?? "-");
    response.writeHead(401, { "content-type": "application/json" });
    response.end(
      JSON.stringify({ type: "error", error: { type: "authentication_error", message: "stub" } }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function runClient(token: string): Promise<string> {
  // The SDK's own copy runs where no client is installed, such as the hosted Linux check, as the other real-client integration tests do.
  const executable = resolveClaudeExecutable() ?? sdkBundledClaudeClient();
  const home = scratchDir("infinitary-setup-token-client-");
  const child = claudeClientSpawn({ token })({
    command: executable,
    args: ["-p", "hi"],
    env: {
      PATH: process.env.PATH,
      HOME: home,
      CLAUDE_CONFIG_DIR: `${home}/c`,
      ANTHROPIC_BASE_URL: base,
      CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: String(CLIENT_TOKEN_DESCRIPTOR),
    },
    signal: new AbortController().signal,
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    output += chunk;
  });
  await new Promise<void>((resolve) => child.on("exit", () => resolve()));
  return output;
}

describe("the Claude client and a setup token on descriptor 3", () => {
  it("sends the stand-in token as its Bearer credential", async () => {
    seen.length = 0;
    await runClient(TOKEN);
    expect(seen).toContain(`Bearer ${TOKEN}`);
  });

  it("ends at Not logged in, sending no request, when the descriptor is empty", async () => {
    seen.length = 0;
    const output = await runClient("");
    expect(output).toContain("Not logged in");
    expect(seen).toEqual([]);
  });
});
