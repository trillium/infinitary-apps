import type { AccountUseWhenMap } from "@shared/accountUseWhen";
import {
  type AccountModelRulesView,
  type AccountModelsRow,
  patternId,
} from "@shared/fork_accountModels";
import type { PanelAccountRulesView } from "@shared/fork_accountRules";
import * as m from "@shared/i18n/messages.generated";
import { panelSignInNames } from "../quota/panelAccountLabels";

/** A Claude account of the first mate's own computer as its vault lists it, in Settings' order. */
export type OwnClaudeAccount = { id: string; label: string; identity?: string | undefined };

type Row = PanelAccountRulesView["accounts"][number];

/**
 * What a panel reads of the account rules (`claude.rules`): the rules'
 * own view and the Use when rules, each account named as `quota.snapshot`
 * names it and nothing else of the account. The view's key, label and login
 * name the account and are dropped here; only the name a panel may see stays.
 *
 * An account of this computer is named by its place among the vault's
 * Claude accounts, as its quota row is (`stampPanelAccountLabels`). One on a
 * computer that runs work has no quota row, so it takes the name
 * `panelSignInNames` gives its sign-in email, and none where it has no email.
 */
export function panelAccountRules(input: {
  view: AccountModelRulesView;
  useWhen: AccountUseWhenMap;
  own: readonly OwnClaudeAccount[];
}): PanelAccountRulesView {
  const { view, useWhen, own } = input;
  const ownKeys = new Set(own.map((account) => account.id));
  const unlisted = view.accounts.filter((row) => !ownKeys.has(row.key));
  const names = panelSignInNames(
    own.map(({ label, identity }) => ({ label, identity })),
    unlisted.map((row) => ({ label: row.label, identity: row.login })),
  );
  const nameBySignIn = (row: AccountModelsRow): string | undefined => {
    for (const signIn of [row.label, row.login ?? ""]) {
      if (!signIn.includes("@")) continue;
      const found = names.find((named) => named.signIn.toLowerCase() === signIn.toLowerCase());
      if (found) return found.name;
    }
    return undefined;
  };
  const accountLabel = (row: AccountModelsRow): string | undefined => {
    if (!ownKeys.has(row.key)) return nameBySignIn(row);
    const place = own.findIndex((account) => account.id === row.key);
    return m.accountsPanelPlace({ number: String(place + 1) });
  };
  const rows: Row[] = view.accounts.map((row) => {
    const name = accountLabel(row);
    const rule = useWhen[row.key];
    const lists = {
      runsOnly: row.models?.map(patternId) ?? [],
      onlyAccountThatRuns: row.onlyHere.map(patternId),
      oneOfTheAccountsThatRun: row.sharedHere.map(patternId),
      // Settings draws "Never runs" only for an account with no list of its own.
      neverRuns: row.models ? [] : row.keptOut,
    };
    return {
      ...(name === undefined ? {} : { accountLabel: name }),
      ...(row.where === undefined ? {} : { where: row.where }),
      useWhen: { use: rule?.use ?? "rules", when: rule ? rule.when.map((c) => ({ ...c })) : [] },
      ...(view.on
        ? {
            modelRules: Object.fromEntries(
              Object.entries(lists).filter(([, models]) => models.length > 0),
            ),
          }
        : {}),
    };
  });
  return { modelRulesOn: view.on, accounts: rows };
}
