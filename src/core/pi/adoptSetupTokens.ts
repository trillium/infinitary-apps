import { defaultClaudeConfigDir } from "../claude/claudeQuota";
import type { SetupTokenAccounts } from "./setupTokenAccounts";

/**
 * The home's adoption of the Claude setup-token files placed in its folder
 * (docs/claude-client.md): each new file becomes an account, and a later
 * file for a login already adopted is left unused, said in the log. With no
 * folder it adopts nothing. `start: false` waits on no client
 * (`SetupTokenAccounts.adopt`).
 */
export function setupTokenAdopter(
  setupTokens: Pick<SetupTokenAccounts, "adopt">,
  tokenDir: string | undefined,
): (options?: { start?: boolean }) => Promise<void> {
  return async (options) => {
    if (!tokenDir) return;
    try {
      const skipped = await setupTokens.adopt(tokenDir, defaultClaudeConfigDir(), options);
      if (skipped.length > 0) {
        // i18n-exempt: an operator log, not a window string
        console.warn(
          `[accounts] a later setup-token file for the same login was left unused: ${skipped.join(", ")}`,
        );
      }
    } catch (error) {
      console.warn("[accounts] setup-token files were not adopted", error);
    }
  };
}
