import type { AccountUseWhen } from "@shared/accountUseWhen";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { MODEL_USE_WHEN_KINDS, type ModelUseWhen } from "@shared/modelUseWhen";
import { useState } from "react";
import { UseWhenEditor, UseWhenTag } from "../accounts/UseWhenPanel";
import { ruleSummary, whyWords } from "../accounts/useWhenWords";
import { Button } from "../design";

/**
 * Use when on a model's panel (docs/use-when.md, "On a model"): the line
 * saying its rule, the tag for what holds it now, the agents working on it,
 * the editor and Why this model. It reads the account rules' words and
 * editor, limited to the conditions a model may keep.
 */
export function ModelUseWhenLine({
  label,
  rule,
  state,
  onSave,
}: {
  label: string;
  rule: ModelUseWhen | undefined;
  state: import("@shared/accountUseWhen").UseWhenState | undefined;
  /** Saves the rule; null puts it back to always. Resolves false when the write was refused. */
  onSave: (rule: ModelUseWhen | null) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState(false);
  const asAccount: AccountUseWhen | undefined = rule
    ? { use: "rules", when: rule.when }
    : undefined;
  return (
    <div className="fm-models-panel-row" data-model-use-when={label} style={{ display: "block" }}>
      <div
        style={{ display: "flex", gap: "var(--space-2)", alignItems: "center", flexWrap: "wrap" }}
      >
        <button
          type="button"
          className="fm-subs-usewhen-open"
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
        >
          {m.settingsUseWhenLabel()} <b>{ruleSummary(asAccount)}</b> ▾
        </button>
        <UseWhenTag state={state} rule={asAccount} />
        {state && state.agents > 0 && (
          <span data-use-when-agents="">
            {m.settingsUseWhenAgentsNow({ count: formatNumber(state.agents) })}
          </span>
        )}
        <Button variant="ghost" size="sm" aria-expanded={why} onClick={() => setWhy((was) => !was)}>
          {m.settingsUseWhenModelWhyTitle()}
        </Button>
      </div>
      {why && (
        <p data-use-when-why="" style={{ margin: "var(--space-1) 0 0" }}>
          {state?.preferred
            ? m.settingsUseWhenModelWhyPinned()
            : state && !state.ok
              ? whyWords(state, asAccount, false)
              : m.settingsUseWhenModelWhyAllowed()}
        </p>
      )}
      {open && (
        <UseWhenEditor
          account={label}
          rule={asAccount}
          kinds={MODEL_USE_WHEN_KINDS}
          model
          onSave={async (next) => {
            const saved = await onSave(next && next.when.length > 0 ? { when: next.when } : null);
            if (saved === false) throw new Error(m.settingsUseWhenModelNotSaved());
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
