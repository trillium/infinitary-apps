import { claudeEnvFor, resolveClaudeExecutable } from "./claudeCli";
import { CLIENT_TOKEN_DESCRIPTOR, claudeClientSpawn } from "./claudeClientProcess";
import { MessageQueue, userMessage } from "./claudeQueryCore";
import type { ClientProbe } from "./claudeTokenLoginRead";

/**
 * The installed Claude client as a login probe, apart from the read's order
 * (`claudeTokenLoginRead.ts`) so the order loads with no client SDK. The
 * token goes to the client on its descriptor; the app sends no request with it.
 */

/** The cheapest model the client offers; a token's short turn asks nothing of it. */
const SHORT_TURN_MODEL = "claude-haiku-5-5";
// i18n-exempt: served to the model, never shown in the app.
const SHORT_TURN_TEXT = "Reply with the single word ok.";

/** The installed client as a probe; none is started when it is not installed. */
export const clientProbe: ClientProbe = async ({ token, configDir, turn, hold }) => {
  const executable = resolveClaudeExecutable();
  if (!executable) return undefined;
  // Loaded here, not at import: the SDK changes the process's environment when
  // it loads, and the computers that only adopt token files must not pay for it.
  const { query: sdkQuery } = await import("@anthropic-ai/claude-agent-sdk");
  const input = new MessageQueue();
  const query = sdkQuery({
    prompt: input,
    options: {
      cwd: configDir,
      pathToClaudeCodeExecutable: executable,
      spawnClaudeCodeProcess: claudeClientSpawn({ token }),
      env: {
        ...claudeEnvFor(undefined, configDir),
        CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: String(CLIENT_TOKEN_DESCRIPTOR),
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
        CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1",
      },
      settingSources: [],
      persistSession: false,
      tools: [],
      maxTurns: 1,
      model: SHORT_TURN_MODEL,
    },
  });
  try {
    if (turn) {
      input.push(userMessage(SHORT_TURN_TEXT));
      for await (const message of query) if (message.type === "result") break;
    }
    const info = await query.accountInfo();
    await hold();
    return typeof info.email === "string" && info.email ? { email: info.email } : {};
  } finally {
    input.close();
    query.close();
  }
};
