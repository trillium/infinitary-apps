import { ClaudeAuthBackend, type ClaudeAuthBackendOptions } from "./claudeAuth";
import { describeClaudeClient, primeClaudeExecutable } from "./claudeCli";
import { readSetupToken, setupTokenRoute } from "./claudeSetupToken";

/**
 * The Claude account backend and what must be learned about the machine's
 * Claude client before anything asks (F14): where Claude Code is, on the
 * person's own search path once it is known, so the Claude chip and the first
 * health read never wait on it. The setup tokens the person already keeps in
 * a folder on this computer are adopted first, so a launch that no shell answered
 * still runs on them (docs/claude-client.md).
 */
export function startHomeClaude(deps: {
  loginPath: Promise<unknown>;
  keychain: ClaudeAuthBackendOptions["keychain"];
  renewalRecord: string | undefined;
  /** The home's setup-token folder; absent where it adopts none (`installedTokenFolder`). */
  tokenDir?: string;
  /** A test's stand-in for the client probe. Production omits it. */
  available?: () => boolean;
  /** A test's stand-in for the client's version, which a program or pool token's health reads. */
  client?: ClaudeAuthBackendOptions["client"];
  /** A test's stand-in for the settings reader. Production omits it. */
  access?: ClaudeAuthBackendOptions["access"];
}): ClaudeAuthBackend {
  void deps.loginPath
    .then(() => primeClaudeExecutable())
    .then(() => console.info(`[claude-client] ${describeClaudeClient()}`));
  return new ClaudeAuthBackend({
    keychain: deps.keychain,
    renewalRecord: deps.renewalRecord,
    // A run's program or pool is this account's access. A folder file is not:
    // each file is its own account. Health must still see the run's token.
    setupToken: async () => {
      const route = setupTokenRoute();
      if (route !== "program" && route !== "pool") return undefined;
      return readSetupToken();
    },
    ...(deps.tokenDir ? { setupTokenDir: deps.tokenDir } : {}),
    ...(deps.available ? { available: deps.available } : {}),
    ...(deps.access ? { access: deps.access } : {}),
    ...(deps.client ? { client: deps.client } : {}),
  });
}
