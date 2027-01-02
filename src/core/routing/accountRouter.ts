import { usedOn } from "@shared/accountUseOn";
import {
  type AccountUseWhen,
  evaluateUseWhen,
  longestWindow,
  type PassFor,
  preferHolds,
  type RowPass,
  type StretchBaseline,
  stretchStart,
  type UseWhenState,
  type UseWhenVerdict,
  type WorkKind,
} from "@shared/accountUseWhen";
import { nextResetOf, type RuleHeldAccount } from "@shared/fork_useAnyway";
import { isOneActiveProvider } from "@shared/providers";
import type { QuotaSnapshotView } from "@shared/quota";
import { CREW_NEAR_FLOOR_PERCENT, compareRunOutRoom } from "@shared/quotaSignals";
import { RECOMMENDATION_EVERY_MS, type RecommendationAnswer } from "@shared/recommendationTool";
import { ASKED_ACCOUNT_REASON, askAllows } from "../computers/fork_accountAsk";
import {
  allowanceRowProviderOf,
  effectiveFromProvider,
  heldReadingNote,
  spentScopes,
} from "../quota/catalog";
import type { DecisionStore } from "../storage/decisionStore";
import { type AccountCandidate, isExhausted, selectAccount } from "./accountPolicy";
import type { PlacedWorkData, PlacedWorkScores } from "./placedWork";
import type { CrewPick } from "./preferredSwitches";
import type { RecommendationTool } from "./recommendationTool";

/**
 * Binds the pure account-selection policy to live inputs (the vault's
 * account pool, the per-account quota snapshot, the provider pin, the
 * Firstmate flagship reservation) and records every decision with its
 * reasons in the decision ledger (`account` rows) - the "why this account"
 * surface, beside the `routing` rows.
 *
 * Selection happens only at attachment points: spawn and resume. A running
 * turn is never re-bound.
 *
 * Every pick reads the task's project first: an account whose Use on leaves
 * it out is never a candidate (`usedOn`), whatever else would rank it.
 */

/**
 * The accounts one computer holds, as the selector reads them: the home's
 * own vault, or a computer that runs work's last report of its sign-ins
 * (`reportedAccountPool`). The rule reads both alike (docs/quota.md,
 * "Which account serves").
 */
export type AccountPool = {
  list(providerId?: string): {
    id: string;
    providerId: string;
    label: string;
    enabled: boolean;
    lastSelectedAt?: number;
  }[];
  pinnedAccount(providerId: string): string | undefined;
  connectedSync(accountId: string): boolean | undefined;
  /** Why a connected account serves nothing right now, if it does not. */
  withheldReason(accountId: string): string | undefined;
  markSelected(accountId: string): void;
  /** The account's Use on list; undefined is All projects (`AccountVault.limitedToSync`). */
  limitedToSync?(accountId: string): readonly string[] | undefined;
  /**
   * A spent allowance held on the account that its own reading does not
   * show (a standing `no_headroom` cut-off): the vault holds it as a typed
   * cut-off, and a computer that runs work reports it on the row while its
   * reading still shows room.
   */
  heldSpent?(accountId: string): boolean;
  /**
   * The models of the account a spent allowance holds now (docs/quota.md,
   * "A hold on one model"), by the hold that also holds a crew lane on one
   * (`AccountServeability.modelHeld`): no reading shows it, and the
   * account's other models serve on.
   */
  heldModels?(accountId: string): readonly string[];
};

/**
 * What the pick reads of Use when (`src/shared/accountUseWhen.ts`), kept at
 * the home by account key (`accountKeyOn`) for every computer's accounts
 * alike. Absent, no account has a rule and no preference ends.
 */
export type UseWhenSource = {
  rule(accountKey: string): AccountUseWhen | undefined;
  /** When the account's Prefer for crew work ends, in ms; undefined holds until switched back. */
  preferEnd(accountKey: string): number | undefined;
  /** The percent left kept at a stretch's first reading (`stretchStart`). */
  baseline(accountKey: string): StretchBaseline | undefined;
  keepBaseline(accountKey: string, baseline: StretchBaseline): void;
  /**
   * How many agents work on the account now, on every computer, counted from
   * the task record: a task holds its slot until it finishes or waits on the
   * captain. `exceptTaskId` is the task the pick is for, which never counts itself.
   */
  agentsOn(accountKey: string, exceptTaskId?: string): number;
  /** Someone is at the captain's computers now (`SomeoneHere.any`). */
  hereNow(): boolean;
  /** When someone was last at them, in ms. */
  lastHereAt(): number | undefined;
  /**
   * When the captain's Use anyway sets the account's rule aside until for
   * `work`, while it still does (docs/use-when.md, "Use anyway"): the first
   * mate's, or one task's. Undefined otherwise.
   */
  passUntil?(accountKey: string, work: PassFor): number | undefined;
  /** Every live pass on the account, for its row. */
  passes?(accountKey: string): RowPass[];
  /** Whether cards and task lines offer Use anyway; absent, they do. */
  anywayOffer?(): boolean;
};

/** Whose work a pick is for: a task or a crew model's pick, and every pool or wait check, is crew work; only the first mate's own pick is not. */
/** `asSibling` reads the first mate's own account as any other, where Use anyway's end reads it. */
type Who = { taskId?: string; kind: WorkKind; asSibling?: true };

/**
 * What the Use when rules hold a task by (`AccountSelector.ruleHold`): the
 * moment they next allow it, when a clock alone decides that, or `spent` when
 * its other accounts have no allowance left, whose reset ends the wait too.
 */
export type RuleHold = { until?: number; spent?: true };

export type AccountSelectorOptions = {
  pool: AccountPool;
  /** Use when, read right after Use on; absent, every account serves whenever it is allowed. */
  useWhen?: UseWhenSource;
  /** The person's Recommendation tool (docs/use-when.md, "Asking my tool"); absent, no pick asks one. */
  recommendation?: RecommendationTool;
  placedWork?: PlacedWorkScores;
  /**
   * The computer that runs work whose accounts this selector picks among,
   * by its id: the work running there charges its reading (`PlacedWorkScores`).
   * Absent for the home's own.
   */
  placedSource?: string;
  quota: { latest(): QuotaSnapshotView | undefined };
  /** The Firstmate flagship account to protect, when one is pinned. */
  flagshipAccountId: () => string | null;
  /** The decision ledger every selection is recorded in. */
  decisions: Pick<DecisionStore, "recordAccount" | "latestRouting">;
  /** Hears each crew pick once it is bound, to say when it starts passing the pin over (`PreferredSwitches`). */
  onCrewPick?: (pick: CrewPick) => void;
  /** The clock a reading's windows and resets are read against; absent, the wall clock. */
  now?: () => number;
  /**
   * The models each account lists (`AccountVault.availableModelsByAccount`):
   * a crewmate's pick leaves out an account whose list names other models
   * but not this one, so the account bound serves the model routing chose.
   * An account with no list, or an empty one, stands in only when no
   * sibling's list names the model. Undefined, as for a computer too old
   * to list what it serves, every account stands in.
   */
  accountModels?: () =>
    | { accountId: string; models: { provider: string; id: string }[] }[]
    | undefined;
  /**
   * The project a task is in, by its id; null for an id that names no task,
   * such as a question asked for a purpose, which only an account on All
   * projects serves.
   */
  projectOf?: (taskId: string) => string | null;
  /**
   * Fork: the one account a task was asked to run on, by its key at the home
   * (`WorkShape.account_ask`), or undefined for a task any account serves.
   * Every pick, offer and resume for that task reads only that account, and
   * no run-out move takes the task off it (`fork_accountAsk.ts`).
   */
  accountAsk?: (taskId: string) => string | undefined;
  /**
   * Fork: the key of the account a task's admin force is for, or undefined
   * (`accountForceOf`). For that task alone the account reads as on and no
   * Use when rule of it skips it (docs/helper/fork_admin-force.md).
   */
  accountForce?: (taskId: string) => string | undefined;
  /** Fork: the models a paused account would list, which `accountModels` leaves out. */
  listedModels?: (account: {
    id: string;
    providerId: string;
  }) => readonly { provider: string; id: string }[];
  /**
   * Fork: whether a task is pinned to one model of its account
   * (`WorkShape.model_ask`), so it draws on that allowance alone: an
   * account past it reads as spent for the task, never as going on credits.
   */
  allowanceOnly?: (taskId: string) => boolean;
  /**
   * How the decision row names the computer and its accounts, for a
   * computer that runs work: its id, and each account by its key at the
   * home (`accountKey`). Absent for the home, whose rows name its own ids.
   */
  recordAs?: { computer: string; key: (accountId: string) => string };
  /**
   * Runs one synchronous run of a resume's or a pick's reads inside one read
   * projection of the task record and the facts it composes, the computers'
   * sign-ins and settings among them (`TaskService.readProjection`); absent,
   * each read goes to its source.
   */
  readFacts?: <T>(read: () => T) => T;
};

export class AccountSelector {
  private readonly listsByEvaluation = new WeakMap<
    PlacedWorkData,
    ReturnType<NonNullable<AccountSelectorOptions["accountModels"]>> | undefined
  >();
  constructor(private readonly options: AccountSelectorOptions) {}

  private keyOf(accountId: string): string {
    const as = this.options.recordAs;
    return as ? as.key(accountId) : accountId;
  }

  /** Fork: the account key a task was asked to run on, if any (`AccountSelectorOptions.accountAsk`). */
  private askOf(taskId: string | undefined): string | undefined {
    return taskId !== undefined ? this.options.accountAsk?.(taskId) : undefined;
  }

  /** Fork: whether the task's asked account, if it has one, is this account. */
  private askedFor(accountId: string, taskId: string | undefined): boolean {
    return askAllows(this.askOf(taskId), this.keyOf(accountId));
  }

  /** Fork: whether the task carries the captain's admin force for this account. */
  private forced(accountId: string, taskId: string | undefined): boolean {
    return taskId !== undefined && this.options.accountForce?.(taskId) === this.keyOf(accountId);
  }

  /**
   * Fork: whether the captain's Use anyway on the account was pressed for this
   * very work and still holds (docs/use-when.md, "Use anyway"). Crew work named
   * by no task, as a pool, a wait or a row reads it, sees no pass.
   */
  private usedAnyway(accountId: string, who: Who): boolean {
    const work: PassFor | undefined =
      who.taskId !== undefined
        ? { taskId: who.taskId }
        : who.kind === "firstmate"
          ? "firstmate"
          : undefined;
    return (
      work !== undefined &&
      this.options.useWhen?.passUntil?.(this.keyOf(accountId), work) !== undefined
    );
  }

  /** Fork: Use on as this task reads it: a forced account serves it whatever its projects. */
  private usable(accountId: string, project: string | null, taskId: string | undefined): boolean {
    return this.forced(accountId, taskId) || this.allows(accountId, project);
  }

  /** Fork: the provider's accounts as this task reads them: a forced one reads as on. */
  private listFor(providerId: string | undefined, taskId: string | undefined) {
    return this.options.pool
      .list(providerId)
      .map((account) =>
        !account.enabled && this.forced(account.id, taskId)
          ? { ...account, enabled: true }
          : account,
      );
  }

  /** The kind of work a call is for: a task, or a pick with a crew model, is crew work. */
  private whoFor(taskId: string | undefined, crew?: unknown): Who {
    return {
      ...(taskId !== undefined ? { taskId } : {}),
      kind: taskId !== undefined || crew !== undefined ? "crew" : "firstmate",
    };
  }

  /**
   * The account Prefer for crew work holds now: the provider's pin while it
   * has not ended. A one-active provider's pin is its active account, not a
   * preference, so it never ends.
   */
  private livePrefer(providerId: string): string | undefined {
    const pinned = this.options.pool.pinnedAccount(providerId);
    if (!pinned || isOneActiveProvider(providerId) || !this.options.useWhen) return pinned;
    const now = this.options.now?.() ?? Date.now();
    return preferHolds(this.options.useWhen.preferEnd(this.keyOf(pinned)), now)
      ? pinned
      : undefined;
  }

  /**
   * Where an account's Prefer for crew work stands once its end has passed
   * (the pin outlives its end until a clock tick clears it): `ended` names the
   * provider whose pin to clear, `unpinned` is already clear, `unknown` is an
   * account this selector does not list (its computer has not reported), and
   * `live` still holds.
   */
  preferEndState(
    accountId: string,
  ): { state: "ended"; providerId: string } | { state: "unpinned" | "unknown" | "live" } {
    const account = this.options.pool.list().find((row) => row.id === accountId);
    if (!account) return { state: "unknown" };
    if (!this.options.useWhen || isOneActiveProvider(account.providerId)) return { state: "live" };
    if (this.options.pool.pinnedAccount(account.providerId) !== accountId)
      return { state: "unpinned" };
    return this.livePrefer(account.providerId) === undefined
      ? { state: "ended", providerId: account.providerId }
      : { state: "live" };
  }

  /**
   * Whether the account's Use when rule lets it serve `who` now, and which
   * condition skipped it if not. The first mate's own account is the
   * captain's pick and no rule reads it for the first mate's work.
   */
  ruleVerdict(
    accountId: string,
    who: Who,
    placed?: PlacedWorkData,
    /** False while the ask itself gathers the accounts every other condition allows. */
    readTool = true,
    /** Fork: an admin force being checked before the task's record carries it. */
    forcing = false,
  ): UseWhenVerdict {
    // Fork: the captain's admin force passes every Use when rule, agent caps
    // included, for that task on that account (docs/helper/fork_admin-force.md).
    if (forcing || this.forced(accountId, who.taskId)) return { ok: true };
    // Fork: so does Use anyway for the work it was pressed for, until the account's next reset.
    if (this.usedAnyway(accountId, who)) return { ok: true };
    const source = this.options.useWhen;
    if (!source) return { ok: true };
    if (
      who.kind === "firstmate" &&
      !who.asSibling &&
      this.options.flagshipAccountId() === accountId
    )
      return { ok: true };
    const account = this.options.pool.list().find((row) => row.id === accountId);
    if (!account) return { ok: true };
    const key = this.keyOf(accountId);
    const rule = source.rule(key);
    if (!rule) return { ok: true };
    const nowMs = this.options.now?.() ?? Date.now();
    const now = new Date(nowMs);
    const quotaId = allowanceRowProviderOf(account.providerId);
    const readings = placed?.readings ?? this.options.quota.latest()?.providers;
    const row = readings?.find((r) => r.accountId === accountId && r.provider === quotaId);
    const longest = longestWindow(row?.windows ?? []);
    const longestLeft = longest?.left;
    let baseline: StretchBaseline | undefined;
    if (longestLeft !== undefined && rule.when.some((c) => c.k === "stretch")) {
      const start = stretchStart(rule, now);
      baseline = source.baseline(key);
      // A stretch counts from its first reading; a window that reset in it starts the count again.
      if (
        start !== undefined &&
        (!baseline || baseline.stretch !== start || longestLeft > baseline.left)
      ) {
        baseline = { stretch: start, left: longestLeft };
        source.keepBaseline(key, baseline);
      }
    }
    const agents = this.agentsOn(key, who.taskId);
    const lastHereAt = source.lastHereAt();
    const tool =
      readTool && rule.when.some((c) => c.k === "tool") ? this.toolFact(account) : undefined;
    return evaluateUseWhen(rule, {
      ...(tool ? { tool } : {}),
      now,
      kind: who.kind,
      // A one-active provider's pin is its active account, never a preference.
      preferred:
        !isOneActiveProvider(account.providerId) &&
        this.livePrefer(account.providerId) === accountId,
      ...(longestLeft !== undefined ? { longestLeft } : {}),
      ...(longest?.resetsAt !== undefined ? { longestResetsAt: longest.resetsAt } : {}),
      ...(baseline ? { stretchBaseline: baseline } : {}),
      agents,
      ...(lastHereAt !== undefined ? { lastHereAt } : {}),
      hereNow: source.hereNow(),
    });
  }

  /**
   * What the tool said of the account. Only a pick asks the tool, so every
   * other read (serving, holds, a work computer's pool, a running turn) passes
   * the condition until the tool has an answer under 30 seconds old, and a
   * provider with one active account is never asked, so it always passes. A
   * pick must see a fresh answer. A row shows the last answer however old.
   */
  private toolFact(account: { id: string; providerId: string; label: string }) {
    const tool = this.options.recommendation;
    if (!tool?.configured()) return "unset" as const;
    if (isOneActiveProvider(account.providerId)) return undefined;
    const last = tool.last(account.providerId);
    const fresh = last && (this.options.now?.() ?? Date.now()) - last.at < RECOMMENDATION_EVERY_MS;
    const answer = this.showingLast || fresh ? last : undefined;
    if (!answer) return this.picking ? ("silent" as const) : undefined;
    if (answer.outcome !== "answered") return "silent" as const;
    return this.recommendedIndex(answer.order, this.keyOf(account.id), account.label) >= 0
      ? ("listed" as const)
      : ("unlisted" as const);
  }

  private showingLast = false;
  private picking = false;

  /** The tool's answer a pick may use: the last one while it is under 30 seconds old. */
  private answerFor(providerId: string): RecommendationAnswer | undefined {
    const answer = this.options.recommendation?.last(providerId);
    if (!answer) return undefined;
    return (this.options.now?.() ?? Date.now()) - answer.at < RECOMMENDATION_EVERY_MS
      ? answer
      : undefined;
  }

  /** Where a key or label stands in the tool's list, -1 when it names neither. */
  private recommendedIndex(order: readonly string[], key: string, label: string): number {
    return order.findIndex(
      (entry) => entry.trim() === key || entry.trim().toLowerCase() === label.toLowerCase(),
    );
  }

  /**
   * The accounts the tool is asked about for a pick: those every other rule
   * and Use on allows, that are on, signed in, not withheld and not spent.
   * Nothing is asked when none is allowed, or for a provider with one active
   * account, which no ranking chooses between.
   */
  private async askTool(
    piProviderId: string,
    crew: { model?: string; passing?: readonly string[] } | undefined,
    placed: PlacedWorkData | undefined,
    taskId: string | undefined,
  ): Promise<void> {
    const tool = this.options.recommendation;
    if (!tool?.configured() || isOneActiveProvider(piProviderId)) return;
    const allowed = this.readFacts(() => {
      const project = this.projectOf(taskId);
      const who = this.whoFor(taskId, crew);
      return this.candidatesFor(
        piProviderId,
        crew?.model,
        placed,
        project,
        "as-read",
        who,
        false,
        taskId === undefined && crew !== undefined,
      ).filter(
        (row) =>
          !row.useWhen &&
          row.enabled &&
          row.connected !== false &&
          !row.withheld &&
          !isExhausted(row) &&
          !crew?.passing?.includes(row.accountId),
      );
    });
    if (allowed.length === 0) return;
    const who = this.whoFor(taskId, crew);
    await tool.ask(piProviderId, {
      provider: piProviderId,
      accounts: allowed.map((row) => ({ label: row.label, key: this.keyOf(row.accountId) })),
      work: who.kind,
    });
  }

  /**
   * Asks the tool for each provider with an account that holds the condition
   * Only when my tool recommends it, before routing reads the condition, so a
   * gate that lets a model through and the pick after it read one answer.
   */
  async askConditioned(taskId?: string): Promise<void> {
    const source = this.options.useWhen;
    if (!source || !this.options.recommendation?.configured()) return;
    const providers = new Set(
      this.options.pool
        .list()
        .filter((account) =>
          source.rule(this.keyOf(account.id))?.when.some((condition) => condition.k === "tool"),
        )
        .map((account) => account.providerId),
    );
    await Promise.all(
      [...providers].map((provider) => this.askTool(provider, {}, undefined, taskId)),
    );
  }

  /** The tool's order as account ids among `candidates`, and the record's words for what it said. */
  private recommendation(
    piProviderId: string,
    candidates: readonly AccountCandidate[],
  ): { order?: string[]; notes: string[] } {
    const tool = this.options.recommendation;
    if (!tool?.configured() || isOneActiveProvider(piProviderId)) return { notes: [] };
    const answer = this.answerFor(piProviderId);
    if (!answer) return { notes: [] };
    if (answer.outcome !== "answered")
      return {
        // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
        notes: [`my tool gave no usable answer (${answer.outcome}); the usual ranking decides`],
      };
    const order = answer.order.flatMap((entry) => {
      const found = candidates.find(
        (row) => this.recommendedIndex([entry], this.keyOf(row.accountId), row.label) === 0,
      );
      return found ? [found.accountId] : [];
    });
    const labels = order.map((id) => candidates.find((row) => row.accountId === id)?.label);
    return {
      order: [...new Set(order)],
      // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
      notes: [
        `my tool recommended: ${labels.length > 0 ? [...new Set(labels)].join(", ") : "none of these accounts"}`,
      ],
    };
  }

  /**
   * Every account's Use when state now, for crew work: what its row says
   * (`UseWhenState`). Keyed by the account's id on this selector's computer.
   */
  ruleStates(): Record<string, UseWhenState> {
    const source = this.options.useWhen;
    const states: Record<string, UseWhenState> = {};
    if (!source) return states;
    return this.readFacts(() => {
      // Each count reads every active task, and a verdict and its row would count one account twice.
      this.agentCounts = new Map();
      // A row says what the tool last said, however long ago; only a pick needs it fresh.
      this.showingLast = true;
      try {
        return this.statesOf(source, states);
      } finally {
        this.agentCounts = undefined;
        this.showingLast = false;
      }
    });
  }

  private agentCounts: Map<string, number> | undefined;

  private agentsOn(key: string, exceptTaskId?: string): number {
    const source = this.options.useWhen;
    if (!source) return 0;
    if (!this.agentCounts || exceptTaskId !== undefined) return source.agentsOn(key, exceptTaskId);
    let count = this.agentCounts.get(key);
    if (count === undefined) {
      count = source.agentsOn(key);
      this.agentCounts.set(key, count);
    }
    return count;
  }

  private statesOf(
    source: NonNullable<AccountSelectorOptions["useWhen"]>,
    states: Record<string, UseWhenState>,
  ): Record<string, UseWhenState> {
    for (const account of this.options.pool.list()) {
      const verdict = this.ruleVerdict(account.id, { kind: "crew" });
      states[account.id] = {
        ok: verdict.ok,
        ...(verdict.ok
          ? {}
          : {
              by: verdict.by,
              ...(verdict.noReading ? { noReading: true as const } : {}),
              ...(verdict.used !== undefined ? { used: verdict.used } : {}),
              ...(verdict.tool ? { tool: verdict.tool } : {}),
              ...(verdict.until !== undefined ? { until: verdict.until } : {}),
            }),
        agents: this.agentsOn(this.keyOf(account.id)),
        preferred:
          !isOneActiveProvider(account.providerId) &&
          this.livePrefer(account.providerId) === account.id,
        ...passesOf(source, this.keyOf(account.id)),
      };
    }
    return states;
  }

  /**
   * What holds the account for `kind` work now, when its Use when rule
   * alone does: the condition and the agents it counts. Undefined while
   * the rule allows it. The first mate's own account is read too, as Use
   * anyway's end needs (docs/use-when.md, "Use anyway").
   */
  ruleHoldOf(
    accountId: string,
    kind: WorkKind,
  ): Pick<RuleHeldAccount, "by" | "agents"> | undefined {
    const verdict = this.ruleVerdict(accountId, { kind, asSibling: true });
    if (verdict.ok) return undefined;
    return { by: verdict.by, agents: this.agentsOn(this.keyOf(accountId)) };
  }

  /** The account's next reset as its reading names it (`nextResetOf`). */
  nextReset(accountId: string): number | undefined {
    const account = this.options.pool.list().find((row) => row.id === accountId);
    if (!account) return undefined;
    const quotaId = allowanceRowProviderOf(account.providerId);
    const row = this.options.quota
      .latest()
      ?.providers.find((r) => r.accountId === accountId && r.provider === quotaId);
    return nextResetOf(row?.windows ?? [], this.options.now?.() ?? Date.now());
  }

  /**
   * The account that would serve the task's `model` of `provider` but for
   * its Use when rule, with room left and a reset ahead (docs/use-when.md,
   * "Use anyway"): the one with the most room. Undefined when no rule holds
   * such an account.
   */
  ruleHeldWithRoom(
    taskId: string | undefined,
    provider: string,
    model: string | undefined,
  ): (RuleHeldAccount & { offer: boolean }) | undefined {
    return this.readFacts(() => {
      const who = this.whoFor(taskId, true);
      const project = this.projectOf(taskId);
      const held = this.candidatesFor(provider, model, undefined, project, "spent", who)
        .filter(
          (row) =>
            row.useWhen &&
            this.serving(row.accountId) &&
            !isExhausted(row) &&
            (row.effectivePercentRemaining ?? 0) > 0,
        )
        .sort((a, b) => (b.effectivePercentRemaining ?? 0) - (a.effectivePercentRemaining ?? 0));
      for (const row of held) {
        const until = this.nextReset(row.accountId);
        const verdict = this.ruleVerdict(row.accountId, who);
        if (until === undefined || verdict.ok) continue;
        return {
          accountId: row.accountId,
          label: row.label,
          left: row.effectivePercentRemaining ?? 0,
          by: verdict.by,
          agents: this.agentsOn(this.keyOf(row.accountId), who.taskId),
          until,
          offer: this.options.useWhen?.anywayOffer?.() !== false,
        };
      }
      return undefined;
    });
  }

  /**
   * When the rules alone would let a task's work start again: the earliest
   * moment among the accounts that serve it but for their rules, when every
   * one names a moment, and undefined when any waits on something no clock
   * decides (an agent cap, someone being here).
   */
  ruleWaitUntil(taskId: string | undefined): number | undefined {
    const who = this.whoFor(taskId, true);
    const untils: (number | undefined)[] = [];
    for (const account of this.ruleOpen(taskId)) {
      const verdict = this.ruleVerdict(account.id, who);
      if (!verdict.ok) untils.push(verdict.until);
    }
    if (untils.length === 0 || untils.some((until) => until === undefined)) return undefined;
    return Math.min(...(untils as number[]));
  }

  /**
   * The accounts that serve the task's provider and model but for their
   * rules: on, serving, and allowed by Use on. The provider and model are
   * those the task's newest routing named; a task with none reads every
   * provider's.
   */
  private ruleOpen(taskId: string | undefined): { id: string }[] {
    const project = this.projectOf(taskId);
    const latest = taskId ? this.options.decisions.latestRouting(taskId) : undefined;
    const provider = latest?.provider ?? undefined;
    const listed = (provider ? this.options.pool.list(provider) : this.options.pool.list()).filter(
      (account) =>
        this.servingButSpent(account.id, taskId) && this.usable(account.id, project, taskId),
    );
    return provider && latest?.model
      ? this.offering(listed, provider, latest.model, this.modelLists(undefined, taskId))
      : listed;
  }

  /**
   * What the rules hold of the task on `model`, or on its newest routed one
   * (`holdOver`); a task with neither reads every provider's accounts.
   */
  ruleHold(
    taskId: string | undefined,
    model?: { provider: string; id?: string | undefined },
  ): RuleHold | undefined {
    return this.readFacts(() => {
      const latest = taskId && !model ? this.options.decisions.latestRouting(taskId) : undefined;
      const on =
        model ?? (latest?.provider ? { provider: latest.provider, id: latest.model } : undefined);
      const providers = on
        ? [on.provider]
        : [...new Set(this.options.pool.list().map((account) => account.providerId))];
      const project = this.projectOf(taskId);
      const who = this.whoFor(taskId, true);
      return this.holdOver(
        providers.flatMap((provider) =>
          this.candidatesFor(provider, on?.id ?? undefined, undefined, project, undefined, who),
        ),
        taskId,
      );
    });
  }

  /**
   * What the rules hold when no account of `rows` may serve: a rule skips
   * one that is on and serving, and every other has no allowance left.
   * Undefined when no rule skips one, or another has room.
   */
  private holdOver(rows: readonly AccountCandidate[], taskId?: string): RuleHold | undefined {
    const serving = rows.filter((row) => this.servingButSpent(row.accountId, taskId));
    const skipped = serving.flatMap((row) => row.useWhen ?? []);
    if (skipped.length === 0) return undefined;
    if (skipped.length < serving.length)
      return serving.every((row) => row.useWhen || isExhausted(row)) ? { spent: true } : undefined;
    const untils = skipped.flatMap((rule) => rule.until ?? []);
    return untils.length < skipped.length ? {} : { until: Math.min(...untils) };
  }

  /** Whether the account's rule lets it serve the task's work now (`ruleVerdict`). */
  ruleAllows(accountId: string, taskId?: string, forcing = false): boolean {
    return this.ruleVerdict(accountId, this.whoFor(taskId, true), undefined, true, forcing).ok;
  }

  /**
   * What a pick reads of the accounts, as one comparable string
   * (`AccountAttachment.servingState`), on whichever computer the pool is
   * of: each account's state, held spent allowance and Use on, the models
   * it lists, and whether each of its own allowance scopes is spent and
   * whether it answers on credits as read now (`spentScopes`), so a reset
   * that passes changes it with no new reading, and its Use on, so a task
   * waiting on a limit tries again once the limit changes.
   */
  servingState(): string {
    const pool = this.options.pool;
    const rows = this.options.quota.latest()?.providers ?? [];
    const now = this.options.now?.() ?? Date.now();
    return JSON.stringify([
      pool
        .list()
        .map((account) => [
          account.id,
          account.providerId,
          account.enabled,
          pool.pinnedAccount(account.providerId) === account.id,
          pool.connectedSync(account.id) ?? null,
          pool.withheldReason(account.id) ?? null,
          pool.limitedToSync?.(account.id) ?? null,
          pool.heldSpent?.(account.id) ?? null,
          this.options.useWhen ? this.ruleVerdict(account.id, { kind: "crew" }).ok : null,
          this.options.useWhen ? this.livePrefer(account.providerId) === account.id : null,
          rows
            .filter((row) => row.accountId === account.id)
            .map((row) => [row.provider, spentScopes(row, now)]),
        ]),
      this.options.accountModels?.() ?? null,
    ]);
  }

  /**
   * Pick the account of `piProviderId` serving a task spawn, and record why.
   * A crewmate's spawn names its `crew` model: the accounts are read in that
   * model's scope and ranked by the crew allowance bands, as routing ranked
   * the model (INF-1714); a decision model's call names none.
   */
  async selectForSpawn(
    taskId: string,
    provider: string,
    crew?: { model: string },
  ): Promise<string | undefined> {
    const pick = await this.pickForSpawn(taskId, provider, crew);
    pick.record();
    pick.selected();
    return pick.accountId;
  }

  /**
   * The account `selectForSpawn` would pick, with its writes kept apart: a
   * move that may still be abandoned after the pick - a stop, a quit or
   * another move meanwhile - writes the decision row (`record`) in the
   * move's own transaction, and marks the account selected (`selected`,
   * the turn-taking mark no transaction rolls back) only once that
   * transaction committed, so an abandoned move leaves neither.
   */
  async pickForSpawn(
    taskId: string,
    piProviderId: string,
    crew?: { model: string; passing?: readonly string[] },
  ): Promise<{ accountId?: string; record(): void; selected(): void }> {
    const placed = await this.preparePlaced();
    await this.askTool(piProviderId, crew, placed, taskId);
    const decision = this.readFacts(() => {
      this.picking = true;
      try {
        return this.decide(piProviderId, crew, placed, taskId);
      } finally {
        this.picking = false;
      }
    });
    if (!decision) return { record: () => {}, selected: () => {} };
    const as = this.options.recordAs;
    const key = (accountId: string) => (as ? as.key(accountId) : accountId);
    const record = () => {
      const skipped = this.readFacts(() => ({
        leftOut: this.leftOutReasons(piProviderId, decision.project, taskId),
        withheld: this.withheldElsewhere(piProviderId),
      }));
      this.options.decisions.recordAccount({
        taskId,
        provider: piProviderId,
        accountId: decision.accountId ? key(decision.accountId) : null,
        reasons: [
          ...skipped.leftOut,
          ...decision.reasons,
          ...heldReadings(decision.pool, Date.now()),
          ...skipped.withheld,
        ],
        facts: {
          kind: "account-candidates",
          candidates: decision.candidates.map((fact) => {
            const at = decision.pool.find((row) => row.accountId === fact.accountId)?.heldReadingAt;
            const keyed = { ...fact, accountId: key(fact.accountId) };
            return at !== undefined ? { ...keyed, heldReadingAt: at } : keyed;
          }),
          ...(decision.pinned ? { pinned: true as const } : {}),
          ...(as ? { computer: as.computer } : {}),
        },
      });
    };
    const selected = () => {
      if (!decision.accountId) return;
      this.options.pool.markSelected(decision.accountId);
      if (crew) this.saidCrewPick(piProviderId, crew.model, decision);
    };
    return { ...(decision.accountId ? { accountId: decision.accountId } : {}), record, selected };
  }

  private saidCrewPick(
    providerId: string,
    model: string,
    decision: { accountId?: string; passedOverPin?: string },
  ): void {
    const preferred = this.livePrefer(providerId);
    const to = decision.accountId;
    this.options.onCrewPick?.({
      providerId,
      model,
      ...(preferred ? { preferred } : {}),
      nearlySpent: (accountId, on) => this.nearlySpent(providerId, accountId, on),
      ...(decision.passedOverPin && to
        ? {
            passedOver: {
              from: this.labelOf(decision.passedOverPin) ?? decision.passedOverPin,
              to: this.labelOf(to) ?? to,
            },
          }
        : {}),
    });
  }

  /** Whether the account reads in the near-floor band, or spent, for `model`; undefined with no reading. */
  private nearlySpent(providerId: string, accountId: string, model: string): boolean | undefined {
    if (this.options.pool.heldSpent?.(accountId)) return true;
    const quotaId = allowanceRowProviderOf(providerId);
    const row = this.options.quota
      .latest()
      ?.providers.find((each) => each.accountId === accountId && each.provider === quotaId);
    const left = effectiveFromProvider(
      row,
      this.options.now?.() ?? Date.now(),
      model,
    ).effectivePercentRemaining;
    return left === undefined ? undefined : left <= CREW_NEAR_FLOOR_PERCENT;
  }

  /**
   * A resume keeps a healthy account; otherwise it prepares a serving
   * sibling, whose decision (`record`) and selection mark (`selected`) are
   * written only once the resumed conversation is accepted. Healthy is on,
   * not known signed out and allowed the task's project by its Use on;
   * given the `model` it resumes on, also of that model's provider and
   * listing it, or listing nothing while no sibling's list names it, since
   * an account that does not serve the model cannot open the turn on any
   * computer. A spent allowance never moves a resume: its work moves only
   * through the run-out move (`runOutTarget`).
   */
  async reselectForResume(
    taskId: string,
    accountId: string | null,
    model?: { provider: string; id: string },
  ): Promise<{
    accountId?: string;
    changed: boolean;
    leftOut?: true;
    held?: RuleHold;
    record?(): void;
    selected?(): void;
  }> {
    const ran = this.readFacts(() => this.resumeKeeps(taskId, accountId, model));
    if (accountId && ran.keeps) return { accountId, changed: false };
    // With no account left to bind, a rule's hold waits: a computer that opens
    // with no account named binds one of its own and reads no rule, so it would
    // take the skipped account, which the task's next turn lets go, and every
    // lane pass would open it again. Else Use on is the cause only when an
    // account that is on would serve the model but leaves the project out.
    const leftOut = (provider: string, model?: string) =>
      this.readFacts(() => {
        const held = this.ruleHold(taskId, { provider, id: model });
        if (held) return { leftOut: true as const, held };
        return this.servesProject(provider, taskId, model) ? {} : { leftOut: true as const };
      });
    const latest = this.options.decisions.latestRouting(taskId);
    if (!latest?.provider)
      return { changed: Boolean(accountId), ...(ran.providerId ? leftOut(ran.providerId) : {}) };
    // A sibling serves the model the resume asks for: a conversation that kept
    // its level resumes on that, not on a later routing row's.
    const routed = model
      ? { provider: model.provider, model: model.id }
      : { provider: latest.provider, model: latest.model };
    const pick = await this.pickForSpawn(
      taskId,
      routed.provider,
      routed.model ? { model: routed.model } : undefined,
    );
    return {
      ...(pick.accountId
        ? { accountId: pick.accountId }
        : leftOut(routed.provider, routed.model ?? undefined)),
      changed: pick.accountId !== (accountId ?? undefined),
      record: pick.record,
      selected: pick.selected,
    };
  }

  /**
   * Whether a resume keeps `accountId` (`reselectForResume`), and that
   * account's provider while the pool still lists it.
   */
  private resumeKeeps(
    taskId: string,
    accountId: string | null,
    model: { provider: string; id: string } | undefined,
  ): { keeps: boolean; providerId?: string } {
    const project = this.projectOf(taskId);
    const account = accountId
      ? this.options.pool.list().find((row) => row.id === accountId)
      : undefined;
    const serves =
      !model ||
      this.candidatesFor(
        model.provider,
        model.id,
        undefined,
        project,
        "as-read",
        this.whoFor(taskId, true),
      ).some((row) => row.accountId === accountId && !row.useWhen);
    const activeAllowed =
      !account ||
      !isOneActiveProvider(account.providerId) ||
      this.options.pool.pinnedAccount(account.providerId) === accountId;
    const keeps =
      accountId !== null &&
      account !== undefined &&
      (account.enabled || this.forced(account.id, taskId)) &&
      activeAllowed &&
      serves &&
      this.options.pool.connectedSync(accountId) !== false &&
      this.usable(accountId, project, taskId) &&
      this.ruleAllows(accountId, taskId);
    return { keeps, ...(account ? { providerId: account.providerId } : {}) };
  }

  /**
   * The account a crewmate's spawn on `model` would bind now, recording
   * nothing: routing ranks the model by this account's reading, so the
   * model and the account that serves it are judged on the same facts.
   * `placed` is the work the routing evaluation already read; `passing`
   * names accounts already failed to open the model. Undefined when no
   * account the task's project may use serves the model, which leaves the
   * model out of that task's choice.
   */
  crewAccount(
    piProviderId: string,
    model: string | undefined,
    placed?: PlacedWorkData,
    taskId?: string,
    passing?: readonly string[],
  ): string | undefined {
    const picked = this.decide(
      piProviderId,
      { ...(model !== undefined ? { model } : {}), ...(passing ? { passing } : {}) },
      placed,
      taskId,
    )?.accountId;
    if (picked) return picked;
    const project = this.projectOf(taskId);
    // In one-active mode, answer the active account even when spent so routing
    // ranks the model on its spent reading rather than falling back to another
    // account or the provider's aggregate reading.
    if (isOneActiveProvider(piProviderId)) {
      const active = this.options.pool.pinnedAccount(piProviderId);
      if (!active) return undefined;
      const candidate = this.candidatesFor(
        piProviderId,
        model,
        placed,
        project,
        "as-read",
        this.whoFor(taskId, true),
      ).find(
        (row) =>
          row.accountId === active &&
          !row.useWhen &&
          row.enabled &&
          row.connected !== false &&
          row.withheld === undefined &&
          !passing?.includes(row.accountId),
      );
      return candidate?.accountId;
    }
    // No account the project may use has room: the model is ranked by the
    // allowed one with the most, so it reads as spent and the task waits.
    // Undefined would rank it by the provider's whole reading, a left-out
    // account's room among it.
    const all = this.options.pool.list(piProviderId);
    if (
      this.askOf(taskId) === undefined &&
      all.every((account) => this.allows(account.id, project))
    )
      return undefined;
    return this.candidatesFor(
      piProviderId,
      model,
      placed,
      project,
      "as-read",
      this.whoFor(taskId, true),
    )
      .filter((row) => row.enabled && !row.useWhen && !passing?.includes(row.accountId))
      .sort(compareRunOutRoom)[0]?.accountId;
  }

  /**
   * Whether Use on leaves the task's project the offering: false only when
   * an account that is on would serve the provider's model (by the same
   * model lists a pick reads, `offering`) and every such account leaves the
   * project out. Without a model, any model of the provider counts. A
   * provider with no account at all is not this selector's to judge.
   * `placed` is the routing evaluation it is asked in, whose model lists
   * it shares (`modelLists`).
   */
  servesProject(
    piProviderId: string,
    taskId?: string,
    model?: string,
    placed?: PlacedWorkData,
  ): boolean {
    const all = this.listFor(piProviderId, taskId);
    if (all.length === 0) return true;
    const project = this.projectOf(taskId);
    const lists = model ? this.modelLists(placed, taskId) : undefined;
    const on = (accounts: typeof all) =>
      this.offering(accounts, piProviderId, model, lists).some((account) => account.enabled);
    return !on(all) || on(all.filter((account) => this.usable(account.id, project, taskId)));
  }

  /**
   * Whether Use when leaves the task an account that serves the provider's
   * model, as `servesProject` does for Use on: false only when an account
   * Use on allows and that is on would serve the model, and every such
   * account is skipped by its rule. `placed` is the evaluation it is asked in.
   */
  servesRules(
    piProviderId: string,
    taskId?: string,
    model?: string,
    placed?: PlacedWorkData,
  ): boolean {
    const project = this.projectOf(taskId);
    const all = this.listFor(piProviderId, taskId).filter((account) =>
      this.usable(account.id, project, taskId),
    );
    if (all.length === 0) return true;
    const lists = model ? this.modelLists(placed, taskId) : undefined;
    const who = this.whoFor(taskId, true);
    const serving = this.offering(all, piProviderId, model, lists).filter((account) =>
      this.servingButSpent(account.id, taskId),
    );
    return (
      serving.length === 0 ||
      serving.some((account) => this.ruleVerdict(account.id, who, placed).ok)
    );
  }

  /** Whether the account's Use on allows `project` (`usedOn`). */
  allows(accountId: string, project: string | null): boolean {
    return usedOn(this.options.pool.limitedToSync?.(accountId), project);
  }

  /** The project a task is in, or null for work tied to no project. */
  projectOf(taskId: string | undefined): string | null {
    return taskId ? (this.options.projectOf?.(taskId) ?? null) : null;
  }

  /**
   * Each lookup reads the pool anew, and a computer's pool narrows its last
   * report against the kept models in settings on every read: a run of
   * lookups inside one projection narrows that report once.
   */
  private readFacts<T>(read: () => T): T {
    return this.options.readFacts ? this.options.readFacts(read) : read();
  }

  private decide(
    piProviderId: string,
    crew: { model?: string; passing?: readonly string[] } | undefined,
    placed: PlacedWorkData | undefined,
    taskId?: string,
  ) {
    const project = this.projectOf(taskId);
    // An account that already failed to open the model is passed over.
    const who = this.whoFor(taskId, crew);
    const candidatesBy = (heldModel: "spent" | "as-read") =>
      this.candidatesFor(piProviderId, crew?.model, placed, project, heldModel, who).filter(
        (row) => !crew?.passing?.includes(row.accountId),
      );
    // Fork: an account asked for this task is no preference, so Prefer is not read for it.
    const asked = this.askOf(taskId) !== undefined;
    const pinned = isOneActiveProvider(piProviderId)
      ? this.options.pool.pinnedAccount(piProviderId)
      : asked
        ? undefined
        : this.livePrefer(piProviderId);
    const flagship = this.options.flagshipAccountId();
    const pickFrom = (candidates: AccountCandidate[]) => {
      const tool = this.recommendation(piProviderId, candidates);
      const decided = {
        ...selectAccount({
          providerId: piProviderId,
          candidates,
          ...(tool.order ? { recommended: tool.order } : {}),
          ...(pinned ? { pinnedAccountId: pinned } : {}),
          ...(flagship ? { protect: { accountId: flagship } } : {}),
          ...(crew ? { bands: true } : {}),
          project,
        }),
        pool: candidates,
        project,
      };
      return {
        ...decided,
        reasons: [...(asked ? [ASKED_ACCOUNT_REASON] : []), ...tool.notes, ...decided.reasons],
      };
    };
    const candidates = candidatesBy("spent");
    if (candidates.length === 0) return undefined;
    const free = pickFrom(candidates);
    if (free.accountId || !candidates.some((row) => this.holdsModel(row.accountId, crew?.model)))
      return free;
    // Routing reads no hold on one model, so it still chose this one: the pick
    // binds an account that holds it, whose lane waits for the hold's reset,
    // rather than failing the start.
    return pickFrom(candidatesBy("as-read"));
  }

  /**
   * The account of the provider that would take `project`'s work off
   * `fromAccountId` if the captain moved it (the switch card): past the pin,
   * since the captain's click is the move, never past Use on. Records
   * nothing.
   */
  roomElsewhere(
    piProviderId: string,
    fromAccountId: string | undefined,
    project: string | null,
  ): string | undefined {
    const candidates = this.candidatesFor(piProviderId, undefined, undefined, project).filter(
      (row) => !row.useWhen && (fromAccountId === undefined || row.accountId !== fromAccountId),
    );
    if (candidates.length === 0) return undefined;
    const flagship = this.options.flagshipAccountId();
    return selectAccount({
      providerId: piProviderId,
      candidates,
      ...(flagship ? { protect: { accountId: flagship } } : {}),
      project,
      // Only for the switch card's offer to the captain, never for binding.
      accountMode: "spread",
    }).accountId;
  }

  /**
   * The account work on `fromAccountId` moves to by itself once that one
   * ran out (docs/claude-client.md, "Moving work between Claude accounts"):
   * one that serves `model` now and whose Use on allows the work's
   * `project`, ranked by room alone (`compareRunOutRoom`). An account a
   * spent allowance still holds whatever its reading says reads as no room
   * (`AccountPool.heldSpent`), and so does one holding this one model
   * (`AccountPool.heldModels`), so work never moves onto it only to move
   * again. Records nothing.
   */
  runOutTarget(
    piProviderId: string,
    fromAccountId: string,
    model: string | undefined,
    project: string | null,
    /** Fork: the task that would move; one asked onto an account never moves by itself. */
    taskId?: string,
  ): string | undefined {
    if (isOneActiveProvider(piProviderId)) return undefined;
    if (this.askOf(taskId) !== undefined) return undefined;
    const candidates = this.candidatesFor(piProviderId, model, undefined, project, "spent").filter(
      (row) =>
        row.accountId !== fromAccountId &&
        !row.useWhen &&
        row.enabled &&
        row.connected !== false &&
        row.withheld === undefined &&
        !isExhausted(row),
    );
    const best = candidates.sort(compareRunOutRoom)[0];
    return best?.accountId;
  }

  /** The active account (pin) of a one-active provider, or undefined. */
  activeAccount(providerId: string): string | undefined {
    return isOneActiveProvider(providerId)
      ? this.options.pool.pinnedAccount(providerId)
      : undefined;
  }

  /**
   * Whether the account's model list offers `model` (ignoring allowance,
   * health, and pin). Answers true when no non-empty model list is on hand
   * for the account.
   */
  offersModel(accountId: string, model: { provider: string; id: string }): boolean {
    const listed = this.options
      .accountModels?.()
      ?.find((row) => row.accountId === accountId)?.models;
    if (!listed || listed.length === 0) return true;
    return listed.some((entry) => entry.provider === model.provider && entry.id === model.id);
  }

  /**
   * Whether the account serves `model` for `project`'s work now, as a pick
   * reads it: its Use on allows the project, and it is on, connected,
   * withheld by nothing, with allowance left, and listing the model - or
   * listing nothing while no allowed sibling's list names it.
   */
  servesNow(
    accountId: string,
    model: { provider: string; id: string },
    project: string | null,
    taskId?: string,
  ): boolean {
    if (
      isOneActiveProvider(model.provider) &&
      this.options.pool.pinnedAccount(model.provider) !== accountId
    )
      return false;
    const candidate = this.candidatesFor(
      model.provider,
      model.id,
      undefined,
      project,
      "as-read",
      this.whoFor(taskId, true),
    ).find((row) => row.accountId === accountId);
    return (
      candidate !== undefined &&
      !candidate.useWhen &&
      candidate.enabled &&
      candidate.connected !== false &&
      candidate.withheld === undefined &&
      !isExhausted(candidate)
    );
  }

  /**
   * Whether the account serves the task's work at all now, so its
   * provider's models are offered where it runs: it serves (`serving`) and
   * its Use on allows the task's project. A spent reading still offers;
   * routing reads it and holds.
   */
  offers(accountId: string, taskId?: string): boolean {
    return (
      this.serving(accountId, taskId) &&
      this.usable(accountId, this.projectOf(taskId), taskId) &&
      this.ruleAllows(accountId, taskId) &&
      this.askedFor(accountId, taskId)
    );
  }

  /**
   * Whether the account serves any work now, whatever its Use on: on, not
   * known signed out, withheld by nothing and holding no spent allowance
   * its reading misses (`AccountPool.heldSpent`).
   */
  serving(accountId: string, taskId?: string): boolean {
    return (
      this.servingButSpent(accountId, taskId) && this.options.pool.heldSpent?.(accountId) !== true
    );
  }

  /**
   * Whether a standing spent allowance alone keeps the account from serving
   * the task's work (`AccountPool.heldSpent`): its provider's models stay
   * offered where it runs, read as spent until the hold's reset, so a start
   * there names the spent allowance and never asks for a sign-in it has.
   */
  heldOnlySpent(accountId: string, taskId?: string): boolean {
    return (
      this.spentAlone(accountId, taskId) &&
      this.usable(accountId, this.projectOf(taskId), taskId) &&
      this.ruleAllows(accountId, taskId) &&
      this.askedFor(accountId, taskId)
    );
  }

  /** The same hold whatever the account's Use on, as `serving` is to `offers`. */
  spentAlone(accountId: string, taskId?: string): boolean {
    return (
      this.options.pool.heldSpent?.(accountId) === true && this.servingButSpent(accountId, taskId)
    );
  }

  /**
   * Whether a hold on `model` is what leaves it no account for the task's
   * work now: an account that would serve it holds it, and no other has
   * room. A pick of it would bind an account that holds its lane at once.
   */
  onlyHeld(piProviderId: string, model: string, taskId?: string): boolean {
    const serving = this.candidatesFor(
      piProviderId,
      model,
      undefined,
      this.projectOf(taskId),
      "spent",
    ).filter((row) => this.servingButSpent(row.accountId, taskId));
    return (
      serving.some((row) => this.holdsModel(row.accountId, model)) && serving.every(isExhausted)
    );
  }

  private holdsModel(accountId: string, model: string | undefined): boolean {
    return (
      model !== undefined && this.options.pool.heldModels?.(accountId)?.includes(model) === true
    );
  }

  private servingButSpent(accountId: string, taskId?: string): boolean {
    const pool = this.options.pool;
    const account = this.listFor(undefined, taskId).find((row) => row.id === accountId);
    if (!account?.enabled || pool.connectedSync(accountId) === false) return false;
    if (
      isOneActiveProvider(account.providerId) &&
      pool.pinnedAccount(account.providerId) !== accountId
    )
      return false;
    return pool.withheldReason(accountId) === undefined;
  }

  /** The work running on each account, read once for one pick, against this computer's reading. */
  private async preparePlaced(): Promise<PlacedWorkData | undefined> {
    return this.options.placedWork?.prepare(
      this.options.quota.latest()?.providers ?? [],
      Date.now(),
      this.options.placedSource,
    );
  }

  labelOf(accountId: string): string | undefined {
    return this.options.pool.list().find((account) => account.id === accountId)?.label;
  }

  providerOf(accountId: string): string | undefined {
    return this.options.pool.list().find((account) => account.id === accountId)?.providerId;
  }

  /** The accounts of the provider whose Use on leaves out `project`, for the record. */
  private leftOutReasons(piProviderId: string, project: string | null, taskId?: string): string[] {
    return this.options.pool
      .list(piProviderId)
      .filter((account) => account.enabled && !this.usable(account.id, project, taskId))
      .map(
        // i18n-exempt: a routing record's reason, read by the first mate's model, never shown as is.
        (account) => `skipped ${account.label}: its Use on leaves out this project`,
      );
  }

  /**
   * The accounts of other providers the pool left out because they serve
   * nothing right now (their models never reached routing), so the row says
   * why they were not in the running.
   */
  private withheldElsewhere(piProviderId: string): string[] {
    return this.options.pool.list().flatMap((account) => {
      if (account.providerId === piProviderId || !account.enabled) return [];
      const reason = this.options.pool.withheldReason(account.id);
      return reason
        ? [`skipped ${account.label} (${account.providerId}): withheld (${reason})`]
        : [];
    });
  }

  /**
   * Which models each account's sign-in lists, read once per routing
   * evaluation: every model it ranks shares that evaluation's `placed`
   * read, and an actual pick prepares its own.
   */
  private modelLists(placed: PlacedWorkData | undefined, taskId?: string) {
    const lists = this.pickedLists(placed);
    // Fork: a paused account lists nothing it serves, so a forced one brings its own list.
    if (taskId === undefined || this.options.accountForce?.(taskId) === undefined) return lists;
    const forced = this.options.pool.list().find((row) => this.forced(row.id, taskId));
    if (!forced || lists?.some((row) => row.accountId === forced.id && row.models.length > 0))
      return lists;
    const models = this.options.listedModels?.(forced) ?? [];
    return models.length > 0
      ? [
          ...(lists ?? []).filter((row) => row.accountId !== forced.id),
          { accountId: forced.id, models: [...models] },
        ]
      : lists;
  }

  private pickedLists(placed: PlacedWorkData | undefined) {
    if (!placed) return this.options.accountModels?.();
    if (!this.listsByEvaluation.has(placed))
      this.listsByEvaluation.set(placed, this.options.accountModels?.());
    return this.listsByEvaluation.get(placed);
  }

  /**
   * The accounts among `accounts` that serve `model`: those whose sign-in
   * lists it, or, when none does, those with no list yet to stand in.
   */
  private offering<T extends { id: string }>(
    accounts: T[],
    piProviderId: string,
    model: string | undefined,
    lists: ReturnType<NonNullable<AccountSelectorOptions["accountModels"]>> | undefined,
  ): T[] {
    if (!model) return accounts;
    const serving = (accountId: string): boolean | undefined => {
      const listed = lists?.find((row) => row.accountId === accountId)?.models;
      if (!listed || listed.length === 0) return undefined;
      return listed.some((entry) => entry.provider === piProviderId && entry.id === model);
    };
    const confirmed = accounts.filter((account) => serving(account.id) === true);
    return confirmed.length > 0
      ? confirmed
      : accounts.filter((account) => serving(account.id) === undefined);
  }

  /**
   * The provider's accounts as a pick weighs them for `model`. `heldModel`
   * says how an account that holds this one model reads: `spent`, as no room
   * left, for a choice that must not land on it, or `as-read`, by its reading.
   */
  private candidatesFor(
    piProviderId: string,
    model: string | undefined,
    placed: PlacedWorkData | undefined,
    project: string | null,
    heldModel: "spent" | "as-read" = "as-read",
    who: Who = { kind: "crew" },
    readTool = true,
    /** True when no task names the project, so no account's Use on leaves it out. */
    anyProject = false,
  ): AccountCandidate[] {
    const snapshot = this.options.quota.latest();
    const rows = placed?.readings ?? snapshot?.providers;
    const quotaId = allowanceRowProviderOf(piProviderId);
    const now = this.options.now?.() ?? Date.now();
    // Every account is scored against one read of the placed work.
    const placedWork = this.options.placedWork;
    const data = placed;
    const lists = model ? this.modelLists(placed, who.taskId) : undefined;
    // Use on comes first: an account the project may not use never stands
    // in for, or is stood in for by, one it may.
    const accounts = this.listFor(piProviderId, who.taskId).filter(
      (account) => anyProject || this.usable(account.id, project, who.taskId),
    );
    // Fork: a task asked onto one account reads no other (`fork_accountAsk.ts`).
    const ask = this.askOf(who.taskId);
    const offered = this.offering(accounts, piProviderId, model, lists).filter((account) =>
      askAllows(ask, this.keyOf(account.id)),
    );
    const allowanceOnly =
      who.taskId !== undefined && this.options.allowanceOnly?.(who.taskId) === true;
    return offered.map((account) => {
      const row = rows?.find(
        (provider) => provider.accountId === account.id && provider.provider === quotaId,
      );
      const effective = effectiveFromProvider(row, now, model);
      const score =
        row && data
          ? placedWork?.score(row, now, model, data, this.options.placedSource)
          : undefined;
      const connected = this.options.pool.connectedSync(account.id);
      const withheld = this.options.pool.withheldReason(account.id);
      // Fork: a forced account brings no Use on to the pick.
      const useOn = this.forced(account.id, who.taskId)
        ? undefined
        : this.options.pool.limitedToSync?.(account.id);
      // A held spent allowance reads as no room left, whatever the reading says.
      const held =
        this.options.pool.heldSpent?.(account.id) === true ||
        (heldModel === "spent" && this.holdsModel(account.id, model));
      const verdict = this.ruleVerdict(account.id, who, placed, readTool);
      return {
        ...(useOn ? { useOn } : {}),
        ...(verdict.ok
          ? {}
          : {
              useWhen: {
                skipped: verdict.why,
                ...(verdict.until !== undefined ? { until: verdict.until } : {}),
              },
            }),
        accountId: account.id,
        label: account.label,
        enabled: account.enabled,
        ...(connected !== undefined ? { connected } : {}),
        ...(withheld ? { withheld } : {}),
        ...(effective.effectivePercentRemaining !== undefined
          ? { effectivePercentRemaining: effective.effectivePercentRemaining }
          : {}),
        ...(effective.paceStatus ? { paceStatus: effective.paceStatus } : {}),
        ...(effective.spendPriority !== undefined
          ? { spendPriority: effective.spendPriority }
          : {}),
        ...(effective.lastsThroughReset !== undefined
          ? { lastsThroughReset: effective.lastsThroughReset }
          : {}),
        ...(effective.heldReadingAt !== undefined
          ? { heldReadingAt: effective.heldReadingAt }
          : {}),
        ...score,
        ...(held ? { effectivePercentRemaining: 0 } : {}),
        ...(effective.onCredits && !held && !allowanceOnly
          ? { onCredits: true, band: "credits" as const }
          : {}),
        ...(account.lastSelectedAt !== undefined ? { lastSelectedAt: account.lastSelectedAt } : {}),
      };
    });
  }
}

/**
 * One record line per account read from a held Claude row's last reading
 * (`routingRow`), naming its age, so the record never passes it off as a
 * fresh reading.
 */
function heldReadings(candidates: readonly AccountCandidate[], now: number): string[] {
  return candidates.flatMap((candidate) =>
    candidate.heldReadingAt === undefined
      ? []
      : [`${candidate.label}: ${heldReadingNote(candidate.heldReadingAt, now)}`],
  );
}

/** A row's live Use anyway passes, when it has any. */
function passesOf(source: UseWhenSource, key: string): { passes?: RowPass[] } {
  const passes = source.passes?.(key) ?? [];
  return passes.length === 0 ? {} : { passes };
}
