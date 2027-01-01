import type { FmEvent } from "@shared/events";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { clientReadsTokenDescriptor, installedClientVersion } from "../claude/setupTokens";
import type { computerPortOf } from "../computers/computers";
import type { HomeDevices } from "../devices/homeDevices";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import type { FirstmateAgent } from "../orchestrator/firstmateAgent";
import type { OfferAnswers } from "../orchestrator/offerAnswers";
import { TICK_PERIOD_MS, type Ticker } from "../orchestrator/ticker";
import type { AccountVault } from "../pi/accountVault";
import { accountKeyOn } from "../placed/accountKeys";
import { accountOnKey } from "../placed/placedAccounts";
import type { PlacedSessions } from "../placed/placedSessions";
import type { HomeQuota } from "../quota/homeQuota";
import { syncSignInAgainCards } from "../quota/needsReauth";
import type { HomeRouting } from "../routing/homeRouting";
import type { TaskService } from "../tasks/taskService";
import { syncComingSoonCards } from "./comingSoon";
import { moveSignInOn } from "./fork_moveSignIn";
import { placeSavedSetupToken } from "./fork_savedSetupTokenFirst";
import { startHomeClaudeCards } from "./homeClaudeCards";

/**
 * The home's account cards on every computer - the Claude account cards,
 * the sign-in-again card and the card asking to move off a provider turned
 * off for now (docs/claude-client.md, docs/quota.md,
 * docs/antigravity-client.md) - and what a cut-off or a changed login sets
 * off as it changes.
 */
export function startHomeAccountCards({
  deviceSignIns,
  computerPort,
  homeRouting,
  tasks,
  placed,
  supervisor,
  ticker,
  broadcastEvent,
  offerAnswers,
  adoptsSetupTokens,
  homeWho,
  vault,
  tokenDir,
  adoptTokens,
  savedTokenFirstOn,
  homeQuota,
  firstmate,
  scheduleWorkPresentation,
  accountsChanged,
}: {
  deviceSignIns: Pick<
    HomeDevices["signIns"],
    | "view"
    | "canMintToken"
    | "deviceIds"
    | "canTrySavedSetupToken"
    | "trySavedSetupToken"
    | "readSavedSetupToken"
  >;
  /** The home's token folder; absent where this start adopts none. */
  tokenDir?: string;
  adoptTokens?: () => Promise<void>;
  /** The switch in Settings, Intelligence; absent, on. */
  savedTokenFirstOn?: () => boolean;
  computerPort: ReturnType<typeof computerPortOf>;
  homeRouting: Pick<HomeRouting, "selectors" | "router">;
  tasks: TaskService;
  placed: Pick<PlacedSessions, "accountOf">;
  supervisor: Pick<CrewSupervisor, "moves" | "cards" | "facts" | "reconcileCutOffs" | "hostOps">;
  ticker: Ticker;
  broadcastEvent: (event: FmEvent) => void;
  offerAnswers: OfferAnswers;
  adoptsSetupTokens?: (computer: string | null) => boolean;
  homeWho?: () => string | undefined;
  vault: Pick<
    AccountVault,
    | "onCutOffChange"
    | "onLoginChange"
    | "onAllowanceReaderChange"
    | "onCustomLimitRefused"
    | "comingSoonHeld"
    | "setupTokens"
  >;
  homeQuota: Pick<HomeQuota, "forgetLogin" | "readerChanged" | "limitRefused">;
  firstmate: Pick<FirstmateAgent, "onCutOffChanged">;
  scheduleWorkPresentation: (trigger?: string) => void;
  /** Tells every window its account rows are out of date. */
  accountsChanged: () => void;
}) {
  // Every change to the task record lists the computers, so the list never goes
  // through `view`, which narrows each report against the kept models in settings.
  const claudeCardIds = () => deviceSignIns.deviceIds();
  const savedSetupTokens: NonNullable<
    Parameters<typeof startHomeClaudeCards>[0]["savedSetupTokens"]
  > = {
    on: () => savedTokenFirstOn?.() !== false,
    canTry: (computer) =>
      computer === null
        ? tokenDir !== undefined && adoptsSetupTokens?.(null) === true
        : adoptsSetupTokens?.(computer) === true && deviceSignIns.canTrySavedSetupToken(computer),
    read: async (ref) => {
      if (ref.computer === null) {
        try {
          return vault.setupTokens.token(ref.accountId);
        } catch {
          return undefined;
        }
      }
      return deviceSignIns.readSavedSetupToken(ref.computer, ref.accountId);
    },
    place: async (accountKey, token) => {
      const { deviceId, accountId } = accountOnKey(accountKey);
      const row = computerPort
        .at(deviceId)
        .signIns.now()
        ?.accounts.find((account) => account.id === accountId);
      const name = row?.identity?.trim();
      if (!name) return "refused";
      if (deviceId === null) {
        if (!tokenDir) return "refused";
        return placeSavedSetupToken({
          folder: tokenDir,
          name,
          token,
          clientReads: () =>
            installedClientVersion().then((version) => clientReadsTokenDescriptor(version)),
          adopt: async () => adoptTokens?.(),
          joined: () => vault.setupTokens.has(accountId),
        });
      }
      return deviceSignIns.trySavedSetupToken(deviceId, accountId, name, token);
    },
  };
  const claudeCards = startHomeClaudeCards({
    computerIds: () => claudeCardIds(),
    computers: () => computerPort,
    selectors: () => homeRouting.selectors,
    tasks,
    boundAccount: (record) =>
      record.deviceId
        ? placed.accountOf(record.deviceId, record.id)
        : (record.accountId ?? undefined),
    waitsToRun: (taskId) => supervisor.facts.servesTurn(taskId, ticker.now()),
    router: homeRouting.router,
    supervisor,
    ticker,
    broadcastEvent,
    offerAnswers,
    ...(adoptsSetupTokens ? { adoptsSetupTokens } : {}),
    // The home mints where it adopts files; a computer, once it says it can (`setup-token-mint-on-work`).
    mintsSetupTokens: (computer: string | null) =>
      computer === null ? adoptsSetupTokens?.(null) === true : deviceSignIns.canMintToken(computer),
    ...(homeWho ? { homeWho } : {}),
    savedSetupTokens,
  });
  const syncClaudeCards = claudeCards.sync;
  // The sign-in-again card, only from proof, on every computer (needsReauth.ts).
  const syncSignInAgain = () =>
    syncSignInAgainCards(claudeCardIds(), computerPort, supervisor.cards);
  ticker.register("coming-soon-cards", TICK_PERIOD_MS, () =>
    syncComingSoonCards({
      heldHere: () => vault.comingSoonHeld(),
      computers: () => deviceSignIns.view().map((computer) => computer.signIns),
      cards: supervisor.cards,
    }),
  );
  // A cut-off recorded or cleared is heard now, not at the next tick: a
  // held lane goes on the moment its account serves again, and so does a
  // paused seat.
  vault.onCutOffChange(() => {
    scheduleWorkPresentation("cutoff");
    accountsChanged();
    supervisor.reconcileCutOffs();
    firstmate.onCutOffChanged();
    syncClaudeCards();
  });
  // A changed login (the machine's Claude login switched, say): what the old
  // login was refused or read is not this account's any more, so its saved
  // refusals and last reading go and a new reading is taken now
  // (docs/quota.md "A changed login"). Health and allowance share the
  // same store reader; there is no separate focus-time identity check.
  vault.onLoginChange((accountId) => homeQuota.forgetLogin(accountId));
  vault.onAllowanceReaderChange((accountId) => homeQuota.readerChanged(accountId));
  vault.onCustomLimitRefused((accountId) => homeQuota.limitRefused(accountId));
  // Fork: a saved sign-in moved on a connected program's ask (fork_moveSignIn.ts).
  const moveSignIn = moveSignInOn({
    computers: () => [
      { id: null, names: ["this-mac"] },
      ...deviceSignIns.view().map((one) => ({ id: one.deviceId, names: [one.name, one.deviceId] })),
    ],
    accounts: (computer) =>
      computerPort
        .at(computer)
        .signIns.now()
        ?.accounts.filter((account) => account.providerId === CLAUDE_PROVIDER_ID) ?? [],
    canTry: savedSetupTokens.canTry,
    read: savedSetupTokens.read,
    place: savedSetupTokens.place,
    keyOn: accountKeyOn,
  });
  return { claudeCards, syncClaudeCards, syncSignInAgain, moveSignIn };
}
