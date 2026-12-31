import type { AccountModelRulesView, AccountModelsRow } from "@shared/fork_accountModels";
import { patternId } from "@shared/fork_accountModels";
import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { create } from "zustand";
import { Switch } from "../design";
import { SETTINGS_QUIET_TEXT, SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * The account model rules in Settings, Intelligence (docs/fork_account-models.md):
 * the feature's switch, and under it each Claude account a rule touches with
 * the models it runs. The rules themselves are set by asking the first mate
 * (`allowed-models`, `model-only-on`), so this draws what is saved and
 * changes only the switch.
 */

type RulesStore = { data: AccountModelRulesView | undefined; refresh: () => Promise<void> };

export const accountModelRulesStore = create<RulesStore>((set) => ({
  data: undefined,
  refresh: async () => {
    const read = window.infinitary?.accounts?.modelRules;
    if (typeof read !== "function") return;
    try {
      set({ data: await read() });
    } catch {
      // A home too old for the rules answers nothing: no line is drawn, and the next change asks again.
    }
  },
}));

/** The feature's switch. A home too old for it answers no value, so a window that controls one draws no row. */
export function ForkAccountModelRulesRow() {
  const save = useSettingSave(() =>
    window.infinitary.accounts.modelRules().then((view) => view.on),
  );
  const refreshRules = accountModelRulesStore((state) => state.refresh);
  useEffect(() => {
    void save.refresh();
    void refreshRules();
    // A rule saved by the first mate changes which models are offered, which this push says.
    return window.infinitary.models.onChanged(() => {
      void save.refresh();
      void refreshRules();
    });
  }, [save.refresh, refreshRules]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="model-account-rules"
      error={save.error}
      title={m.settingsAccountModelRulesTitle()}
      description={m.settingsAccountModelRulesDescription()}
      detail={<AccountModelRulesList />}
      control={
        <Switch
          aria-label={m.settingsAccountModelRulesTitle()}
          checked={save.value}
          disabled={save.saving}
          onChange={(enabled) =>
            void save.save(() =>
              window.infinitary.accounts.setModelRulesOn(enabled).then((view) => {
                accountModelRulesStore.setState({ data: view });
                return view.on;
              }),
            )
          }
        />
      }
    />
  );
}

type RulePart = { hook: string; label: string; models: string[] };

/**
 * What an account's model rules leave it: the models it runs, the models it
 * alone runs, and, with no list of its own, the models kept from it. Empty
 * for an account no rule touches.
 */
function ruleParts(row: AccountModelsRow): RulePart[] {
  return [
    ...(row.models
      ? [{ hook: "only", label: m.settingsAccountModelsOnly(), models: row.models.map(patternId) }]
      : []),
    ...(row.onlyHere.length > 0
      ? [
          {
            hook: "only-here",
            label: m.settingsAccountModelsOnlyHere(),
            models: row.onlyHere.map(patternId),
          },
        ]
      : []),
    ...(!row.models && row.keptOut.length > 0
      ? [{ hook: "never", label: m.settingsAccountModelsNever(), models: row.keptOut }]
      : []),
  ];
}

/** Each account a rule touches, under the switch; nothing while the rules are off or none is saved. */
function AccountModelRulesList() {
  const view = accountModelRulesStore((state) => state.data);
  const rows = (view?.on ? view.accounts : [])
    .map((row) => ({ row, parts: ruleParts(row) }))
    .filter((entry) => entry.parts.length > 0);
  if (rows.length === 0) return null;
  return (
    <div
      data-account-model-rules-list=""
      style={{
        display: "grid",
        rowGap: "var(--space-1)",
        marginTop: "var(--space-2)",
        fontSize: "var(--text-sm)",
        color: SETTINGS_QUIET_TEXT,
      }}
    >
      {rows.map(({ row, parts }) => (
        <div key={row.key} data-account-models-line={row.key}>
          <span style={{ color: "var(--fg-1)" }}>{row.label}</span>
          {row.where ? ` ${row.where}` : ""}
          {parts.map((part) => (
            <span key={part.hook} data-account-models={part.hook}>
              {" · "}
              {part.label} <span className="inf-mono">{part.models.join(", ")}</span>
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
