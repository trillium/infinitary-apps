/**
 * The account rules as a panel reads them (`claude.rules`;
 * docs/fork_account-models.md, "What a panel reads"). Type-only, as every
 * panel contract is; the home's own shape is `panelAccountRulesSchema`
 * (`src/shared/fork_accountRules.ts`).
 */

/** One condition of a Use when rule; every condition must hold. */
export type PanelUseWhenCondition =
  | { k: "hours"; from: number; to: number; days: "every" | "weekdays" | "weekends" }
  | { k: "keep"; pct: number }
  | { k: "stretch"; points: number }
  | { k: "agents"; max: number }
  | { k: "away"; minutes: number }
  | { k: "only"; who: "crew" | "firstmate" }
  | { k: "tool" };

export type PanelAccountRule = {
  /** What `quota.snapshot` calls the account ("Account 2"); absent where it names none. */
  accountLabel?: string;
  /** The computer its sign-in is on, as Settings says it; absent for the first mate's own computer. */
  where?: string;
  /** `say` is Only when I say; `rules` is By the rules, always when `when` is empty. */
  useWhen: { use: "rules" | "say"; when: PanelUseWhenCondition[] };
  /**
   * Present only while the switch is on. Each list is the models as saved
   * (`claude-fable-*`), and absent when empty: Runs only; The only account
   * that runs; One of the accounts that run; Never runs.
   */
  modelRules?: {
    runsOnly?: string[];
    onlyAccountThatRuns?: string[];
    oneOfTheAccountsThatRun?: string[];
    neverRuns?: string[];
  };
};

/**
 * `claude.rules`: each Claude account's Use when rule and model rules.
 * This read changes nothing, and no panel changes a model rule (a Use when
 * rule has its own separately granted action). It re-reads when a rule or
 * the switch changes.
 */
export type PanelAccountRules = {
  modelRulesOn: boolean;
  accounts: PanelAccountRule[];
};
