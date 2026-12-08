import { ClaudeAuthBackend, type ClaudeAuthBackendOptions } from "./claudeAuth";
import { describeClaudeClient, primeClaudeExecutable } from "./claudeCli";
import { adoptDefaultTokenFolder } from "./claudeTokenFolder";

/**
 * The Claude account backend and what must be learned about the machine's
 * Claude client before anything asks (F14): where Claude Code is, on the
 * person's own search path once it is known, so the Claude chip and the first
 * health read never wait on it. The setup tokens the person already keeps in
 * a folder on this Mac are adopted first, so a launch that no shell answered
 * still runs on them (docs/claude-client.md).
 */
export function startHomeClaude(deps: {
  loginPath: Promise<unknown>;
  keychain: ClaudeAuthBackendOptions["keychain"];
  renewalRecord: string | undefined;
  /** This Mac's setup-token folder, when the installed app adopts it. */
  tokenDir?: string;
}): ClaudeAuthBackend {
  void deps.loginPath
    .then(() => primeClaudeExecutable())
    .then(() => console.info(`[claude-client] ${describeClaudeClient()}`));
  // The folder stays listed for Settings. Sessions do not use its one-token pick.
  adoptDefaultTokenFolder();
  return new ClaudeAuthBackend({
    keychain: deps.keychain,
    renewalRecord: deps.renewalRecord,
    ...(deps.tokenDir ? { setupTokenDir: deps.tokenDir } : {}),
  });
}
