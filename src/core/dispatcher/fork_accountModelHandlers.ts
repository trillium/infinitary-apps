import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { servedProviderOf } from "@shared/quota";
import { claudeAvailableModels } from "../claude/claudeModels";
import type { CoreServices } from "../coreServices";
import type { CoreEventSink } from "../events";
import { accountModelLimits } from "../routing/fork_accountModelLimits";
import { AccountModelRuleChanges } from "../routing/fork_accountModelRules";

type Needs = Pick<
  CoreServices,
  "settings" | "vault" | "deviceSignIns" | "computerPort" | "availableModels"
>;

const changes = new WeakMap<object, AccountModelRuleChanges>();

/**
 * The account model rules' changes and reads for a home's services (fork;
 * docs/fork_account-models.md): one for each home, made at its first
 * request, over the one owner of the rules (`accountModelLimits`).
 */
export function accountModelRuleChanges(services: Needs): AccountModelRuleChanges {
  let made = changes.get(services.settings);
  if (made) return made;
  const { settings, vault, deviceSignIns, computerPort } = services;
  made = new AccountModelRuleChanges({
    limits: accountModelLimits(settings),
    // Every computer's accounts by the one shape the port answers, the first mate's own included.
    at: (deviceId) => {
      const computer = computerPort.at(deviceId);
      return {
        accounts: computer.signIns.now()?.accounts.map((account) => ({
          id: account.id,
          providerId: account.providerId,
          label: account.label,
          login: account.identity ?? account.tokenLogin,
        })),
        who: computer.place?.who,
        where: computer.place?.where,
      };
    },
    devices: () => deviceSignIns.deviceIds(),
    // Every model the provider is known to serve: each account's own list
    // before any rule narrows it, each computer's, and Claude's shipped list.
    known: (providerId) => {
      const seen = new Map<string, { provider: string; id: string; name?: string }>();
      const add = (model: { provider: string; id: string; name?: string }) => {
        if (servedProviderOf(model.provider) !== providerId || seen.has(model.id)) return;
        seen.set(model.id, {
          provider: providerId,
          id: model.id,
          ...(model.name ? { name: model.name } : {}),
        });
      };
      services.availableModels().forEach(add);
      for (const account of vault.list(providerId)) vault.listedModels(account).forEach(add);
      for (const deviceId of deviceSignIns.deviceIds())
        for (const row of deviceSignIns.lastSaid(deviceId)?.served ?? []) row.models.forEach(add);
      if (providerId === CLAUDE_PROVIDER_ID) claudeAvailableModels().forEach(add);
      return [...seen.values()];
    },
    seat: () => {
      const accountId = settings.getFirstmateAccount();
      const model = settings.getFirstmateModel();
      return accountId && model ? { accountId, model } : undefined;
    },
  });
  changes.set(services.settings, made);
  return made;
}

type Handlers = {
  [C in Extract<CoreInvokeChannel, `inf:accounts:model-rules:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => InvokeResponse<C>;
};

/** The account model rules' request handlers (docs/fork_account-models.md). */
export function accountModelHandlers(services: Needs, emit: CoreEventSink): Handlers {
  const rules = () => accountModelRuleChanges(services);
  // A rule changes which models this computer offers, so every list drawn from them is read again.
  const changed = <T>(answer: T): T => {
    emit("inf:models:changed", { ok: true });
    return answer;
  };
  return {
    "inf:accounts:model-rules:read": () => rules().view(),
    "inf:accounts:model-rules:account": (request) => changed(rules().setAccount(request)),
    "inf:accounts:model-rules:only": (request) => changed(rules().setOnly(request)),
    "inf:accounts:model-rules:on": (on) => {
      rules().setOn(on);
      return changed(rules().view());
    },
  };
}
