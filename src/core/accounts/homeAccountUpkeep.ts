import type { FmEvent } from "@shared/events";
import type { computerPortOf } from "../computers/computers";
import { computerReported } from "../devices/computerReported";
import type { DeviceSetup } from "../devices/deviceSetup";
import type { HomeDevices } from "../devices/homeDevices";
import type { StepRunner } from "../freeze/passSteps";
import { CATALOG_REFRESH_EVERY_MS } from "../models/accountStore";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import type { FirstmateAgent } from "../orchestrator/firstmateAgent";
import type { Flagship } from "../orchestrator/flagship";
import { TICK_PERIOD_MS, type Ticker } from "../orchestrator/ticker";
import { accountKey, accountOnKey } from "../placed/placedAccounts";
import { earlyResets } from "../quota/earlyReset";
import type { startHomeCredits } from "../quota/homeCredits";
import type { QuotaService } from "../quota/quotaService";
import type { HomeRouting } from "../routing/homeRouting";
import { reconcileModelNews, reportsOf } from "../routing/modelNews";
import type { PlacedWorkScores } from "../routing/placedWork";
import { registerPreferEnds } from "../routing/preferEnds";
import { LOCAL_MACHINE_ID } from "../session/session";
import type { SettingsStore } from "../storage/settingsStore";
import type { OwnAccounts } from "./ownAccounts";

/**
 * The home's account upkeep: model news reconciliation across every computer,
 * sign-in report handling, quota-refresh reactions, the daily liveness and
 * catalog refresh timers (docs/model-lists.md, docs/quota.md), and the ticks
 * that end a Prefer for crew work (docs/use-when.md) and adopt a new setup
 * token file (docs/claude-client.md).
 */
export function startHomeAccountUpkeep({
  own,
  deviceSignIns,
  computerPort,
  slots,
  flagship,
  broadcastEvent,
  homeDevices,
  placedWork,
  onDeviceCredits,
  scheduleWorkPresentation,
  supervisor,
  deviceSetup,
  syncClaudeCards,
  syncSignInAgain,
  claudeCards,
  ticker,
  quota,
  firstmate,
  reconcileFirstRun,
  step,
  selectors,
  settings,
  adoptTokens,
}: {
  own: Pick<OwnAccounts, "vault" | "served" | "refreshCatalogs" | "antigravity">;
  deviceSignIns: HomeDevices["signIns"];
  computerPort: ReturnType<typeof computerPortOf>;
  slots: HomeRouting["slots"];
  flagship: Pick<Flagship, "providerNameOf">;
  broadcastEvent: (event: FmEvent) => void;
  homeDevices: Pick<HomeDevices, "attachSignIns">;
  placedWork: Pick<PlacedWorkScores, "observe">;
  onDeviceCredits: (deviceId: string) => void;
  scheduleWorkPresentation: (trigger?: string) => void;
  supervisor: Pick<CrewSupervisor, "reconcileCutOffs" | "placement" | "starts" | "watch">;
  deviceSetup: Pick<DeviceSetup, "signInsChanged">;
  syncClaudeCards: () => void;
  syncSignInAgain: () => void;
  claudeCards: {
    signInEnded: (accountId: string) => void;
    mintEnded: (computer: string | null, name: string, outcome?: string) => void;
  };
  ticker: Pick<Ticker, "now" | "register">;
  quota: Pick<QuotaService, "latest" | "recatalog">;
  firstmate: Pick<FirstmateAgent, "onQuotaRefreshed">;
  reconcileFirstRun: () => void;
  step: StepRunner;
  selectors: HomeRouting["selectors"];
  settings: Pick<SettingsStore, "preferEnds" | "setPreferEnd" | "getEarlyReset">;
  /** The home's setup-token folder adoption; absent where it adopts none (`installedTokenFolder`). */
  adoptTokens?: () => Promise<void>;
}) {
  const { vault, served, refreshCatalogs, antigravity } = own;
  // Prefer for crew work for an hour ends on its own: a tick unpins the account, so the
  // star and the first mate's read stop saying it is preferred (docs/use-when.md).
  registerPreferEnds({
    ticker,
    period: TICK_PERIOD_MS,
    ends: () => settings.preferEnds(),
    split: accountOnKey,
    selectors,
    unpin: (deviceId, providerId) =>
      computerPort.at(deviceId).signIns.set({ kind: "pin", providerId, accountId: null }),
    forget: (key) => settings.setPreferEnd(key, null),
  });
  // A token file placed in the folder is adopted within a tick, so the sign-in
  // card's Use a setup token needs no restart.
  const adoptTokenFiles = async () => {
    if (!adoptTokens || vault.setupTokens.busy()) return;
    await adoptTokens();
    syncClaudeCards();
  };
  if (adoptTokens) ticker.register("setup-token-adopt", TICK_PERIOD_MS, adoptTokenFiles);
  // Models a read brought in or took away, seeded and said once each
  // (modelNews.ts), over every computer's read lists.
  const reconcileActivation = async () =>
    reconcileModelNews({
      vault,
      served,
      computers: await reportsOf(
        deviceSignIns.deviceIds().map((deviceId) => computerPort.at(deviceId)),
      ),
      slots,
      providerName: (providerId) => flagship.providerNameOf(providerId),
      note: (text) => broadcastEvent({ type: "firstmate_note", text }),
    });
  // A limit a newer reading shows has reset ends its hold, on whichever
  // computer holds it (docs/quota.md, "A limit that resets early").
  const early = earlyResets({
    computers: { ids: () => deviceSignIns.deviceIds(), at: (id) => computerPort.at(id) },
    on: () => settings.getEarlyReset(),
    now: ticker.now,
    log: (line) => console.warn(`[quota] ${line}`),
  });
  homeDevices.attachSignIns(
    computerReported({
      lastSaid: (deviceId) => deviceSignIns.lastSaid(deviceId),
      observe: (deviceId, reading) => placedWork.observe(deviceId, reading),
      credits: (deviceId) => onDeviceCredits(deviceId),
      presentWork: () => scheduleWorkPresentation("device-sign-ins"),
      reconcileCutOffs: () => supervisor.reconcileCutOffs(),
      setupChanged: (deviceId) => deviceSetup.signInsChanged(deviceId),
      placementChanged: (deviceId) => supervisor.placement.deviceSignInsChanged(deviceId),
      spentRead: (deviceId) => supervisor.starts.allowanceRead(deviceId),
      syncCards: () => {
        syncClaudeCards();
        syncSignInAgain();
        void early.read();
      },
      sweepGates: (now) => supervisor.watch.sweepGates(now),
      modelNews: reconcileActivation,
      now: ticker.now,
    }),
    (deviceId, accountId) => claudeCards.signInEnded(accountKey(deviceId, accountId)),
    (deviceId, name, outcome) => claudeCards.mintEnded(deviceId, name, outcome),
  );
  // The low-frequency liveness sweep (broker refresh posture): a
  // harness-owned auth status read per enabled account on app start and
  // daily - keeps idle Pi tokens warm. Cards for a dead credential come
  // from the quota snapshot's proof, not from !connected.
  const sweepAccountLiveness = async () => {
    await vault.sweepLiveness().catch(() => []);
  };
  return {
    /** Takes every settled read into the board's lists and news now; resolves once it has. */
    modelNews: reconcileActivation,
    startSweeps: (
      credits: Pick<ReturnType<typeof startHomeCredits>, "creditsCards" | "autoSavedResets">,
    ) => {
      const { creditsCards, autoSavedResets } = credits;
      const onQuotaRefreshed = () => {
        const snapshot = quota.latest();
        syncSignInAgain();
        creditsCards.readHere(snapshot);
        autoSavedResets.read();
        syncClaudeCards();
        firstmate.onQuotaRefreshed();
        // This Mac's new reading, or a switch turned, may begin or end what holds its crew work.
        supervisor.reconcileCutOffs();
        // A start that found no room here, or that this Mac's spent allowance stopped, may route again.
        void supervisor.starts.allowanceRead(LOCAL_MACHINE_ID);
        // A refresh may clear a quota-reset gate (R1).
        void supervisor.watch.sweepGates(ticker.now());
        void reconcileActivation();
        void early.read();
      };
      void reconcileActivation();
      // The token files the start left: new ones, and those with an unread login. Never awaited.
      void adoptTokenFiles();
      // A settled read moved what an account serves: the catalog routing walks
      // is rebuilt over the last snapshot (no fetch), then the lists and news.
      const onCatalogSettled = () => {
        quota.recatalog();
        void reconcileActivation();
        reconcileFirstRun();
      };
      // The runtime catalog reads (docs/model-lists.md): started, never awaited,
      // and only once the sweep has refreshed which accounts are connected.
      // Claude's catalog read takes the store slot; a rejected allowance read
      // during it defers until the next reading rather than queueing a refresh.
      void sweepAccountLiveness().then(() => {
        void reconcileActivation();
        reconcileFirstRun();
        void served.refreshAll();
        // Antigravity's offers are the program's answer, asked with no conversation.
        void antigravity.checkOffers();
      });
      const startIntervals = () => {
        const livenessInterval = setInterval(
          () => {
            void step("account-liveness", () =>
              sweepAccountLiveness().then(() => {
                reconcileFirstRun();
                return served.refreshAll();
              }),
            );
          },
          24 * 60 * 60 * 1000,
        );
        // A model a connected account's provider publishes reaches its lists while
        // the app stays open (docs/model-lists.md, "Where "served" comes from").
        const catalogInterval = setInterval(() => {
          void step("catalog-refresh", () => {
            const refreshed = refreshCatalogs();
            void antigravity.checkOffers();
            return refreshed;
          });
        }, CATALOG_REFRESH_EVERY_MS);
        return () => {
          clearInterval(livenessInterval);
          clearInterval(catalogInterval);
        };
      };
      return { onQuotaRefreshed, onCatalogSettled, startIntervals };
    },
  };
}
