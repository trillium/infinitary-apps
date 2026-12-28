import { deviceLabel, deviceRunsWork } from "@shared/devices";
import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { parseOfferingKey } from "@shared/modelSlots";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaSnapshotView } from "@shared/quota";
import { USAGE_SWITCH_OFF } from "@shared/usageNow";
import type { AccountNow } from "../computers/computers";
import type { CoreServices } from "../coreServices";
import { accountOnKey } from "../placed/accountKeys";
import {
  type AllowanceReading,
  type KnownAccount,
  readUsageNow,
  type WorkingTask,
} from "../usage/usageNow";

type UsageNowHandlers = {
  [C in Extract<CoreInvokeChannel, "inf:usage:now">]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/**
 * `inf:usage:now` (docs/usage-now.md): the crew and each account's newest call,
 * read from the ledger and from the sign-ins the home and its computers hold.
 * Refused while its Settings, Integrations switch is off, by every door alike.
 */
export function usageNowHandlers(
  services: Pick<
    CoreServices,
    | "recordDatabase"
    | "supervisor"
    | "firstmate"
    | "computers"
    | "computerPort"
    | "connector"
    | "devices"
    | "ownComputerName"
  >,
): UsageNowHandlers {
  return {
    "inf:usage:now": () => {
      if (!services.connector.store.usageOn()) throw new Error(USAGE_SWITCH_OFF);
      const devices = services.computers.list();
      const nameOf = (deviceId: string | null): string => {
        if (deviceId === null) return services.devices.names.own() ?? services.ownComputerName;
        const device = devices.find((one) => one.id === deviceId);
        return device ? deviceLabel(device) : deviceId;
      };
      const known: KnownAccount[] = [];
      const allowance: AllowanceReading[] = [];
      const seen = new Set<string>();
      const hold = (accounts: readonly AccountNow[]) => {
        for (const account of accounts) {
          if (seen.has(account.id)) continue;
          seen.add(account.id);
          const email = [account.identity, account.tokenLogin].find((one) => one?.includes("@"));
          known.push({
            id: account.id,
            provider: account.providerId,
            name: email && account.providerId === CLAUDE_PROVIDER_ID ? email : account.label,
            ...(account.providerId === CLAUDE_PROVIDER_ID && email
              ? {
                  login: {
                    email,
                    ...(account.organization ? { organization: account.organization } : {}),
                  },
                }
              : {}),
          });
        }
      };
      const read = (snapshot: QuotaSnapshotView | null | undefined) => {
        for (const row of snapshot?.providers ?? [])
          if (row.accountId)
            allowance.push({
              accountId: row.accountId,
              measuredAt: row.measuredAt ?? snapshot?.fetchedAt ?? 0,
              windows: row.windows.map((window) => ({
                label: window.label,
                ...(window.percentRemaining === undefined
                  ? {}
                  : { percentRemaining: window.percentRemaining }),
              })),
            });
      };
      const places: (string | null)[] = [
        null,
        ...devices.filter((device) => deviceRunsWork(device.kind)).map((device) => device.id),
      ];
      for (const place of places) {
        let now: ReturnType<ReturnType<typeof services.computerPort.at>["signIns"]["now"]>;
        try {
          now = services.computerPort.at(place).signIns.now();
        } catch {
          continue;
        }
        if (!now) continue;
        hold(now.accounts);
        read(now.allowance);
      }
      // A task on another computer keeps no account on its record after a switch there; the app reads the one it is bound to.
      const accountOf = (taskId: string, recorded: string | null | undefined) => {
        const bound = services.supervisor.boundAccount(taskId);
        const id = bound ? accountOnKey(bound).accountId : (recorded ?? undefined);
        return id ? { accountId: id } : {};
      };
      const working: WorkingTask[] = services.supervisor.facts.workingTasks().map((record) => ({
        key: record.key,
        title: record.title,
        deviceId: record.deviceId ?? null,
        ...accountOf(record.id, record.accountId),
        ...(record.model ? { model: parseOfferingKey(record.model).id } : {}),
        ...(record.startedAt ? { startedAt: record.startedAt } : {}),
      }));
      return readUsageNow({
        db: services.recordDatabase,
        now: Date.now(),
        counts: services.supervisor.facts.crewCounts(),
        firstMateRunning: services.firstmate.isBusy(),
        working,
        known,
        allowance,
        computerName: nameOf,
      });
    },
  };
}
