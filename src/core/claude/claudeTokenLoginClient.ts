import type { Query } from "@anthropic-ai/claude-agent-sdk";
import { claudeEnvFor, primeClaudeExecutable, resolveClaudeExecutable } from "./claudeCli";
import { CLIENT_TOKEN_DESCRIPTOR, claudeClientSpawn } from "./claudeClientProcess";
import { withIdleClaudeQuery } from "./claudeIdleQuery";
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

/** How long the client has to answer a start with no prompt, the wait for its policy answer included. */
const START_TIMEOUT_MS = 30_000;
/** How long one short turn has to finish. */
const TURN_TIMEOUT_MS = 60_000;

/**
 * The installed client as a probe. None is started when it is not installed;
 * the client's place is looked up the way the app's other reads look it up,
 * through the login shell's path too. A probe that cannot start or runs past
 * its time limit answers nothing, so a slow or offline start holds adoption for at most its time limits.
 */
export const clientProbe: ClientProbe = async ({ token, configDir, turn, hold }) => {
  await primeClaudeExecutable();
  const executable = resolveClaudeExecutable();
  if (!executable) return undefined;
  const env = {
    CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: String(CLIENT_TOKEN_DESCRIPTOR),
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1",
  };
  const emailOf = (info: { email?: unknown }) =>
    typeof info.email === "string" && info.email ? { email: info.email } : {};
  try {
    if (!turn) {
      // An idle session: no turn runs, so a start costs no allowance.
      return await withIdleClaudeQuery<Query, { email?: string }>(
        {
          cwd: configDir,
          configDir,
          timeoutMs: START_TIMEOUT_MS,
          // i18n-exempt: an operator-only reason; the probe answers nothing on it.
          timeoutText: "The Claude client did not answer a login read in time.",
          spawn: claudeClientSpawn({ token }),
          env,
        },
        async (query) => {
          const info = await query.accountInfo();
          await hold();
          return emailOf(info);
        },
      );
    }
    return await shortTurn({ token, configDir, executable, env, hold, emailOf });
  } catch {
    return undefined;
  }
};

/**
 * Whether a turn's closing result says Claude answered. The client also closes
 * a failed turn (a sign-in refusal, or a connection lost after its retries)
 * with subtype success and `is_error` true, so only a success that is not an
 * error counts (`src/shared/authFailure.ts`).
 */
export function turnReachedClaude(result: { subtype: string; is_error?: boolean }): boolean {
  return result.subtype === "success" && result.is_error !== true;
}

async function shortTurn(input: {
  token: string;
  configDir: string;
  executable: string;
  env: NodeJS.ProcessEnv;
  hold: () => Promise<unknown>;
  emailOf: (info: { email?: unknown }) => { email?: string };
}): Promise<{ email?: string; answered?: true }> {
  // Loaded here, not at import: the SDK changes the process's environment when
  // it loads, and the computers that only adopt token files must not pay for it.
  const { query: sdkQuery } = await import("@anthropic-ai/claude-agent-sdk");
  const messages = new MessageQueue();
  const query = sdkQuery({
    prompt: messages,
    options: {
      cwd: input.configDir,
      pathToClaudeCodeExecutable: input.executable,
      spawnClaudeCodeProcess: claudeClientSpawn({ token: input.token }),
      env: { ...claudeEnvFor(undefined, input.configDir), ...input.env },
      settingSources: [],
      strictMcpConfig: true,
      persistSession: false,
      tools: [],
      maxTurns: 1,
      model: SHORT_TURN_MODEL,
    },
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      (async () => {
        messages.push(userMessage(SHORT_TURN_TEXT));
        let answered = false;
        for await (const message of query) {
          if (message.type !== "result") continue;
          answered = turnReachedClaude(message);
          break;
        }
        const info = await query.accountInfo();
        await input.hold();
        return { ...input.emailOf(info), ...(answered ? { answered: true as const } : {}) };
      })(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("turn limit")), TURN_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    messages.close();
    query.close();
  }
}
