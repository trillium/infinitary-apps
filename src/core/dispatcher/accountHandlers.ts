import { PREFER_HOUR_MS } from "@shared/accountUseWhen";
import { withTaskKeys } from "@shared/fork_useAnyway";
import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { isOneActiveProvider } from "@shared/providers";
import { clientSetup } from "../accounts/clientSetup";
import { activateOneActiveAndMoveTasks } from "../accounts/oneActiveSwitch";
import type { CoreServices } from "../coreServices";
import { accountKeyOn, accountOnKey } from "../placed/placedAccounts";

type AccountHandlers = {
  [C in Extract<
    CoreInvokeChannel,
    | "inf:auth:missing-clients"
    | "inf:auth:install-client"
    | "inf:accounts:try-again"
    | "inf:accounts:remove"
    | "inf:accounts:rename"
    | "inf:accounts:set-enabled"
    | "inf:accounts:keep-going"
    | "inf:accounts:use-on"
    | "inf:accounts:pin"
    | "inf:accounts:use-when"
    | "inf:accounts:use-when:read"
    | "inf:accounts:recommendation-tool"
    | "inf:accounts:use-anyway"
    | "inf:accounts:use-anyway-offer:get"
    | "inf:accounts:use-anyway-offer:set"
    | "inf:accounts:allowance-reader"
    | "inf:accounts:allowance-reader-check"
    | "inf:accounts:budget"
    | "inf:accounts:allowance-reader-offers"
    | "inf:accounts:allowance-reader-offer"
    | "inf:spent-starts"
    | "inf:spent-starts:answer"
  >]: (...args: InvokeRequest<C>) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/**
 * Where each account or project sign-in change names the computer that runs
 * work it is for (`computer-account-settings`), by its request's index:
 * the dispatcher reads that computer's own accounts or sign-ins for its trail.
 */
const CHANGES_THERE: Partial<Record<string, number>> = {
  "inf:accounts:keep-going": 2,
  "inf:accounts:allowance-reader": 2,
  "inf:accounts:use-on": 2,
  "inf:accounts:use-saved-resets": 2,
  "inf:accounts:rename": 2,
  "inf:accounts:set-enabled": 2,
  "inf:accounts:pin": 2,
  "inf:accounts:use-when": 2,
  "inf:accounts:remove": 1,
  "inf:accounts:try-again": 1,
  "inf:models:check": 1,
  "inf:forges:commit-identity": 3,
  "inf:forges:sign-out": 1,
};

/** The computer a request's argument names: by its id, or as its options' `deviceId`. */
export function requestTarget(argument: unknown): string | undefined {
  const named =
    typeof argument === "string"
      ? argument
      : (argument as { deviceId?: unknown } | null | undefined)?.deviceId;
  return typeof named === "string" ? named : undefined;
}

/** The computer such a change is for. */
export function changeThere(channel: string, args: readonly unknown[]): string | undefined {
  const index = CHANGES_THERE[channel];
  return index === undefined ? undefined : requestTarget(args[index]);
}

/**
 * An account's own settings and its disconnect, on the computer that holds
 * it: this Mac's own, or a computer that runs work's own (docs/helper.md,
 * "Its own sign-ins"), each through the computer port. The core dispatcher
 * validates requests and authority before these calls.
 */
export function accountHandlers(services: CoreServices): AccountHandlers {
  const at = (deviceId: string | undefined) => services.computerPort.at(deviceId ?? null).signIns;
  const setupClients = clientSetup(services);
  return {
    "inf:auth:missing-clients": setupClients.missing,
    "inf:auth:install-client": setupClients.install,
    "inf:accounts:try-again": async (accountId, deviceId) => {
      await at(deviceId).set({ kind: "refusal", accountId, refused: false });
      return { ok: true as const };
    },
    "inf:accounts:remove": async (accountId, deviceId) => {
      const change = await services.moveBeforeDisconnect(accountKeyOn(deviceId ?? null, accountId));
      await at(deviceId).set({ kind: "remove", accountId });
      if (change)
        services.firstmate.notifyOp({ facts: { kind: "claude-disconnected", ...change } }, "agent");
      return { ok: true as const };
    },
    "inf:accounts:rename": async (accountId, label, deviceId) => {
      await at(deviceId).set({ kind: "rename", accountId, label });
      return { ok: true as const };
    },
    "inf:accounts:set-enabled": async (accountId, enabled, deviceId) => {
      await at(deviceId).set({ kind: "set-enabled", accountId, enabled });
      return { ok: true as const };
    },
    "inf:accounts:keep-going": async (accountId, on, deviceId) => {
      await services.setKeepGoingOnCredits(accountId, on, deviceId);
      return { ok: true as const };
    },
    "inf:accounts:allowance-reader": async (accountId, command, deviceId) => {
      await at(deviceId).set({ kind: "allowance-reader", accountId, command });
      return { ok: true as const };
    },
    "inf:accounts:allowance-reader-check": (command, deviceId) => at(deviceId).checkReader(command),
    "inf:accounts:budget": async (accountId, budget) => {
      await services.setBudget(accountId, budget);
      return { ok: true as const };
    },
    "inf:accounts:use-on": async (accountId, projects, deviceId) => {
      await at(deviceId).set({ kind: "use-on", accountId, projects });
      return { ok: true as const };
    },
    "inf:accounts:allowance-reader-offers": () => services.settings.allowanceReaderOffers(),
    "inf:spent-starts": () => services.supervisor.starts.spent.cardsUp(),
    "inf:spent-starts:answer": (deviceId, level, choice) => {
      services.supervisor.starts.spent.answerFromWords(deviceId, level, choice);
      return { ok: true as const };
    },
    "inf:accounts:allowance-reader-offer": (accountId, state) => {
      services.settings.setAllowanceReaderOffer(accountId, state, Date.now());
      return { ok: true as const };
    },
    "inf:accounts:use-when": (accountId, rule, deviceId) => {
      const { found, where } = deviceId
        ? {
            found: services.deviceSignIns
              .lastSaid(deviceId)
              ?.accounts.find((r) => r.id === accountId),
            where: services.deviceSignIns.placeOf(deviceId)?.where,
          }
        : { found: services.vault.get(accountId), where: undefined };
      // A rule for an account nothing here lists is refused, naming what to pass.
      if (!found)
        throw new Error(
          `No account ${accountId} ${deviceId ? "on that computer" : "on this Mac"}: pass an id from device-sign-in's state or the accounts list.`,
        );
      services.settings.setAccountUseWhen(accountKeyOn(deviceId ?? null, accountId), rule);
      return {
        ok: true as const,
        ...(found.label ? { label: found.label } : {}),
        ...(where ? { where } : {}),
      };
    },
    "inf:accounts:use-when:read": () => {
      const { state, toolOutcomes } = services.useWhenRead();
      return {
        rules: services.settings.accountUseWhen(),
        preferEnds: services.settings.preferEnds(),
        state: withTaskKeys(state, (taskId) => services.tasks.get(taskId)?.key),
        recommendationTool: services.settings.recommendationTool(),
        toolOutcomes,
      };
    },
    "inf:accounts:recommendation-tool": (setting) => {
      services.settings.setRecommendationTool(setting);
      return { ok: true as const };
    },
    // Use anyway on a task's could-not-start line (docs/use-when.md, "Use anyway"):
    // the pass for that task first, then the record's own Try again, whose refusal comes back as text.
    "inf:accounts:use-anyway": (accountKey, taskId) => {
      // A notice saved while the switch was on still names the offer; switched off, nothing is set.
      if (!services.anyway.offerOn())
        throw new Error("Offer Use anyway is switched off in Settings, Intelligence.");
      const until = services.anyway.pass(accountKey, taskId);
      if (until === undefined)
        throw new Error(
          "Its allowance reading names no reset ahead, so its Use when rule stays as it is.",
        );
      const refused = services.supervisor.hostOps.runTaskOp(taskId, "start-task");
      if (refused) throw new Error(refused);
      return { ok: true as const, until };
    },
    "inf:accounts:use-anyway-offer:get": () => services.anyway.offerOn(),
    "inf:accounts:use-anyway-offer:set": (on) => {
      services.anyway.setOfferOn(on);
      return services.anyway.offerOn();
    },
    "inf:accounts:pin": async (providerId, accountId, deviceId, preferFor) => {
      const target = deviceId ?? undefined;
      // Prefer for crew work gains an end: an hour from now, or until switched back.
      // Each new pin replaces its own account's end, and clearing the preference drops the
      // ends of that provider's accounts there, so a later pin by any route never meets a stale one.
      const providerOf = (id: string) =>
        (target
          ? services.deviceSignIns.lastSaid(target)?.accounts.find((row) => row.id === id)
          : services.vault.get(id)
        )?.providerId;
      const clearEnds = () => {
        for (const key of Object.keys(services.settings.preferEnds())) {
          const { deviceId: on, accountId: id } = accountOnKey(key);
          if (on === (target ?? null) && providerOf(id) === providerId)
            services.settings.setPreferEnd(key, null);
        }
      };
      const setEnd = (id: string) => {
        if (isOneActiveProvider(providerId)) return;
        const key = accountKeyOn(target ?? null, id);
        services.settings.setPreferEnd(
          key,
          preferFor === "hour" ? Date.now() + PREFER_HOUR_MS : null,
        );
      };
      if (accountId !== null && isOneActiveProvider(providerId)) {
        const computer = target ?? null;
        await activateOneActiveAndMoveTasks({
          toAccountKey: accountKeyOn(computer, accountId),
          providerId,
          port: services.computerPort,
          settings: services.settings,
          firstmate: services.firstmate,
          tasks: services.tasks,
          boundAccount: (taskId) => services.supervisor.boundAccount(taskId),
          switchAccount: (taskId, toKey, opts) =>
            services.supervisor.moves.switchAccount(taskId, toKey, opts),
          broadcastEvent: services.broadcastEvent,
        });
        return { ok: true as const };
      }
      await at(target).set({ kind: "pin", providerId, accountId });
      if (accountId === null) clearEnds();
      else setEnd(accountId);
      return { ok: true as const };
    },
  };
}

/** The vault's account views, each with its saved Use when rule laid on for the phone and the window. */
export async function viewsWithUseWhen(services: CoreServices) {
  const rules = services.settings.accountUseWhen();
  return (await services.vault.views()).map((view) => {
    const useWhen = rules[accountKeyOn(null, view.id)];
    return useWhen ? { ...view, useWhen } : view;
  });
}
