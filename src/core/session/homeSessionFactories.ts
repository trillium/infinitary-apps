import { checkMissingLogin } from "../accounts/loginMissing";
import type { AntigravityHome } from "../antigravity/antigravityHome";
import type { ResolveClaudeSettings } from "../claude/claudeAccess";
import { claudeReportingDeps } from "../claude/claudeCostPolicy";
import { claudePersonSetupDeps } from "../claude/claudePersonEnv";
import { defaultClaudeConfigDir } from "../claude/claudeQuota";
import { readSetupToken, setupTokenRoute } from "../claude/claudeSetupToken";
import { createClaudeSessionFactory } from "../claude/session";
import { accountSessionToken, tokenCommandSet } from "../claude/setupTokens";
import { type Lent, lend } from "../crewHost/fork_hostedCrew";
import type { JobManager } from "../jobs/jobManager";
import type { AccountStore } from "../models/accountStore";
import type { OpenCodeHome } from "../opencode/opencodeHome";
import type { AppPaths } from "../paths";
import { createPiSessionFactory } from "../pi/sessionFactory";
import { claudeStoreDirOf, type HomeQuota } from "../quota/homeQuota";
import { BoundsWatcher, type SessionClock } from "./bounds";
import type { SessionFactories } from "./session";

/**
 * Every model session the app opens comes from one factory per backend
 * (the session contract): a crewmate's, the question's one-shots and the
 * Firstmate seat's rolling session alike, each its role's preset. Pi's in
 * process, a crewmate's bash the host's own event-driven one (R2); Claude's
 * on the machine's own client and default login, a rolling session's record
 * in the app's own store. One watcher holds every session of both to its
 * spec's time bounds on the one clock (`session/bounds.ts`). The admission
 * gate is each factory's: a role states the steer it needs, and a backend
 * that cannot honestly deliver it refuses the session rather than degrade
 * into it.
 */
export function startHomeSessionFactories({
  paths,
  version,
  clock,
  jobs,
  vault,
  served,
  antigravity,
  opencode,
  loginFolders,
  recordClaudeRateLimit,
  homeQuota,
  addBypassCard,
  resolveWorkSettings,
}: {
  paths: Pick<AppPaths, "piAgentDir">;
  version: string;
  clock: SessionClock;
  jobs: Pick<JobManager, "run">;
  vault: AccountStore["vault"];
  served: AccountStore["served"];
  antigravity: Pick<AntigravityHome, "sessions">;
  opencode: Pick<OpenCodeHome, "sessions">;
  loginFolders: () => string[];
  recordClaudeRateLimit: NonNullable<
    Parameters<typeof createClaudeSessionFactory>[0]["onRateLimit"]
  >;
  homeQuota: Pick<HomeQuota, "limitRefused" | "noteCutOff" | "noteServedPaid">;
  /** Late-bound: the crew whose stack holds the card is built after the factories. */
  addBypassCard: () => void;
  /** The Claude settings reader each session's admission and mode read; a journey's stand-in. */
  resolveWorkSettings?: ResolveClaudeSettings;
}): SessionFactories {
  const bounds = new BoundsWatcher(clock);
  // Heard of the app's own Claude sessions and of those its crew hosts hold.
  const hears: Lent["claude"] = {
    onRateLimit: recordClaudeRateLimit,
    onLimitRefused: homeQuota.limitRefused,
    onServed: (accountId) => vault.noteAccepted(accountId),
    onLoginMissing: (accountId) => {
      void checkMissingLogin(vault, accountId, homeQuota.noteCutOff).catch((error: unknown) =>
        console.warn(`[claude-session] a missing login was not checked: ${String(error)}`),
      );
    },
    onBypassWithheld: addBypassCard,
  };
  return {
    pi: bounds.factory(
      createPiSessionFactory({
        agentDir: paths.piAgentDir,
        runBash: (input) => jobs.run(input),
        speedCapabilities: (accountId, id) =>
          accountId ? served.speeds(accountId, id) : undefined,
        onServedSpeed: (accountId, id, speed) => served.noteServedSpeed(accountId, id, speed),
        onServedPaid: homeQuota.noteServedPaid,
        persistentOffered: (accountId, id) =>
          accountId ? served.persistent(accountId, id) : false,
      }),
    ),
    claude: bounds.factory(
      createClaudeSessionFactory({
        ...lend("claude", hears),
        configDir: defaultClaudeConfigDir(),
        configDirOf: (accountId) => claudeStoreDirOf(vault, accountId) ?? defaultClaudeConfigDir(),
        loginFolders,
        clock,
        runBash: (input) => jobs.run(input),
        log: (line) => console.warn(`[claude-session] ${line}`),
        ...claudePersonSetupDeps(),
        ...(resolveWorkSettings ? { resolveWorkSettings } : {}),
        setupToken: (accountId) =>
          accountSessionToken({
            accountId,
            route: setupTokenRoute(),
            readRunToken: () => readSetupToken(),
            commandSet: tokenCommandSet,
            fileToken: (id) => Promise.resolve(vault.setupTokens.token(id)),
          }),
        ...claudeReportingDeps(),
      }),
    ),
    // Crewmates on the person's installed Antigravity (docs/antigravity-client.md).
    antigravity: bounds.factory(antigravity.sessions(version, served)),
    opencode: bounds.factory(opencode.sessions(version, served)),
  };
}
