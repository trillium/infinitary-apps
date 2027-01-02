import { lend } from "../crewHost/fork_hostedCrew";
import type { AccountStore } from "../models/accountStore";
import { readSetupToken, setupTokenRoute } from "./claudeSetupToken";
import { createClaudeSessionFactory as createFactory } from "./session";
import { accountSessionToken, tokenCommandSet } from "./setupTokens";

/** The home's own Claude sessions, as `startHomeSessionFactories` makes their factory. */
type HomeClaudeDeps = Parameters<typeof createFactory>[0];

/** The factory, with what its sessions tell the home of their accounts told of those its crew hosts hold too. */
export function createClaudeSessionFactory(deps: HomeClaudeDeps): ReturnType<typeof createFactory> {
  const { onRateLimit, onLimitRefused, onServed, onLoginMissing, onBypassWithheld } = deps;
  lend("claude", { onRateLimit, onLimitRefused, onServed, onLoginMissing, onBypassWithheld });
  return createFactory(deps);
}

/** The setup token an account's session signs in with, where it has one (docs/claude-client.md). */
export const sessionTokenOf =
  (vault: AccountStore["vault"]): NonNullable<HomeClaudeDeps["setupToken"]> =>
  (accountId) =>
    accountSessionToken({
      accountId,
      route: setupTokenRoute(),
      readRunToken: () => readSetupToken(),
      commandSet: tokenCommandSet,
      fileToken: (id) => Promise.resolve(vault.setupTokens.token(id)),
    });
