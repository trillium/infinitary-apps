import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { claudeClientVersion, compareVersions, resolveClaudeExecutable } from "./claudeCli";
import { CLIENT_TOKEN_DESCRIPTOR, claudeClientSpawn } from "./claudeClientProcess";
import { DESCRIPTOR_CLIENT_FLOOR } from "./setupTokens";

vi.setConfig({ testTimeout: 30_000 });

/**
 * A setup token reaches the installed client on descriptor 3 and is the
 * Bearer credential it sends, and an empty descriptor leaves it signed out.
 * The claim rests on the client, so the client runs here, started by the same
 * spawn the session uses. A crew session names its task, which on Linux starts
 * the client through a shell that must pass the descriptor on (FORK-1599: the
 * setup tokens are on all the systems). Confirmed on Claude Code 2.1.337. A
 * machine with no client skips; an older client fails.
 */

const TOKEN = "sk-ant-oat01-stand-in-for-the-descriptor";

let server: Server;
let base = "";
let executable: string | undefined;
let version: string | undefined;
const seen: string[] = [];
let clientErrors = "";

beforeAll(async () => {
  executable = resolveClaudeExecutable();
  if (executable) version = await claudeClientVersion(executable);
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

async function runClient(token: string, owner?: string): Promise<string> {
  if (!executable) throw new Error("The installed Claude client is missing.");
  const home = scratchDir("infinitary-setup-token-client-");
  const child = claudeClientSpawn({ token, ...(owner ? { owner } : {}) })({
    command: executable,
    args: ["-p", "hi"],
    env: {
      PATH: process.env.PATH,
      // SystemRoot is what a Windows program needs to open a socket; the home folders keep the client in the scratch folder and the temp folders are the runner's own.
      ...(process.platform === "win32"
        ? {
            SystemRoot: process.env.SystemRoot,
            USERPROFILE: home,
            APPDATA: `${home}\\AppData`,
            LOCALAPPDATA: `${home}\\AppData\\Local`,
            TEMP: process.env.TEMP,
            TMP: process.env.TMP,
          }
        : {}),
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
  // The spawn's declared type omits stderr, which the real child has.
  const stderr = (child as { stderr?: NodeJS.ReadableStream }).stderr;
  stderr?.setEncoding?.("utf8");
  stderr?.on("data", (chunk: string) => {
    clientErrors += chunk;
  });
  const timer = setTimeout(() => child.kill("SIGKILL"), 25_000);
  await new Promise<void>((resolve) => child.on("exit", () => resolve()));
  clearTimeout(timer);
  return output;
}

describe("the installed client and a setup token on descriptor 3", () => {
  it.skipIf(!resolveClaudeExecutable()).each([
    ["a session of no task", undefined],
    ["a crew session", "setup_token_check"],
  ])("sends the stand-in token as its Bearer credential: %s", async (_session, owner) => {
    expect(compareVersions(version ?? "0.0.0", DESCRIPTOR_CLIENT_FLOOR)).toBeGreaterThanOrEqual(0);
    seen.length = 0;
    clientErrors = "";
    await runClient(TOKEN, owner);
    expect(seen, `client stderr: ${clientErrors.slice(0, 2000)}`).toContain(`Bearer ${TOKEN}`);
  });

  it.skipIf(!resolveClaudeExecutable())(
    "ends at Not logged in, sending no request, when the descriptor is empty",
    async () => {
      seen.length = 0;
      const output = await runClient("");
      expect(output).toContain("Not logged in");
      expect(seen).toEqual([]);
    },
  );
});
