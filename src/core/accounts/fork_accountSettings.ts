import type { AccountView } from "@shared/accounts";
import { type SetupSettings, setupPreferRefusal } from "@shared/fork_accountSetup";
import { isOneActiveProvider } from "@shared/providers";
import type { SetupRequest } from "./fork_accountSetup";

/**
 * Fork: an account's own settings as `infinitary-axi account edit` sets them
 * (docs/helper/fork_account-commands.md, "An account's own settings"): paused
 * or not, preferred or not, and its budget, through the requests the window's
 * row menu sends. The command's own edit and the job that sets them after a
 * connection's save both set them here, so both refuse and answer alike.
 *
 * `changed` gains each setting as it is set, in a few words, so a caller
 * whose later setting is refused still knows what was set before it.
 */
export async function applySetupSettings(
  request: SetupRequest,
  id: string,
  settings: SetupSettings,
  changed: string[] = [],
): Promise<string[]> {
  if (settings.enabled !== undefined) {
    await request("inf:accounts:set-enabled", [id, settings.enabled]);
    changed.push(settings.enabled ? "resumed" : "paused");
  }
  if (settings.prefer !== undefined) {
    const account = (await request<AccountView[]>("inf:accounts:list", [])).find(
      (one) => one.id === id,
    );
    const refusal = setupPreferRefusal(account, account?.label ?? id, settings);
    if (refusal || !account) throw new Error(refusal ?? `No account ${id}`);
    await request("inf:accounts:pin", [account.providerId, settings.prefer ? id : null]);
    // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
    changed.push(
      !settings.prefer
        ? "no longer preferred"
        : isOneActiveProvider(account.providerId)
          ? "made active: the first mate and the running tasks on this provider's other accounts move to it"
          : "preferred for crew work",
    );
  }
  if (settings.budget !== undefined) {
    await request("inf:accounts:budget", [id, settings.budget]);
    // i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
    changed.push(
      settings.budget
        ? `budget $${settings.budget.usd}/${settings.budget.period}`
        : "budget removed",
    );
  }
  return changed;
}
