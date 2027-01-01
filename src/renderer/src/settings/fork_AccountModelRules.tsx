import { FACT_GAP } from "@shared/factGap";
import type { AccountModelRulesView, AccountModelsRow } from "@shared/fork_accountModels";
import { patternId } from "@shared/fork_accountModels";
import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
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

/**
 * Turns the rules on or off. On is refused while the saved rules would keep
 * the first mate's account from its model; the view names that seat, so the
 * window says why in its own words instead of the answer written for a
 * first mate's tool call.
 */
export async function switchRules(
  accounts: Pick<typeof window.infinitary.accounts, "setModelRulesOn" | "modelRules">,
  enabled: boolean,
): Promise<AccountModelRulesView> {
  try {
    return await accounts.setModelRulesOn(enabled);
  } catch (refused) {
    const kept = enabled ? (await accounts.modelRules()).seatKept : undefined;
    if (!kept) throw refused;
    throw new Error(m.settingsAccountModelRulesSeatKept(kept));
  }
}

/** The feature's switch. A home too old for it answers no value, so a window that controls one draws no row. */
export function ForkAccountModelRulesRow() {
  const save = useSettingSave(() => window.infinitary.accounts.modelRules());
  useEffect(() => {
    void save.refresh();
    // A rule saved by the first mate changes which models are offered, which this push says.
    return window.infinitary.models.onChanged(() => void save.refresh());
  }, [save.refresh]);
  const view = save.value;
  if (view === null) return null;
  return (
    <SettingRow
      id="model-account-rules"
      error={save.error}
      title={m.settingsAccountModelRulesTitle()}
      description={m.settingsAccountModelRulesDescription()}
      detail={<AccountModelRulesList view={view} />}
      control={
        <Switch
          aria-label={m.settingsAccountModelRulesTitle()}
          checked={view.on}
          onChange={(enabled) =>
            void save.save(
              () => switchRules(window.infinitary.accounts, enabled),
              (view) => ({ ...view, on: enabled }),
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
 * alone runs, the models it runs beside other named accounts, and, with no
 * list of its own, the models kept from it. Empty for an account no rule
 * touches.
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
    ...(row.sharedHere.length > 0
      ? [
          {
            hook: "shared-here",
            label: m.settingsAccountModelsSharedHere(),
            models: row.sharedHere.map(patternId),
          },
        ]
      : []),
    ...(!row.models && row.keptOut.length > 0
      ? [{ hook: "never", label: m.settingsAccountModelsNever(), models: row.keptOut }]
      : []),
  ];
}

/** Each account a rule touches, under the switch; nothing while the rules are off or none is saved. */
export function AccountModelRulesList({ view }: { view: AccountModelRulesView }) {
  const rows = (view.on ? view.accounts : [])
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
              {FACT_GAP}
              {part.label}{" "}
              <span style={{ fontFamily: "var(--font-mono)" }}>{part.models.join(", ")}</span>
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
