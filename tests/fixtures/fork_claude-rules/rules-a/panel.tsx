import type { PanelAccountRules, PanelProps } from "@firstmate/contracts";
import { useEffect, useState } from "react";

/** The test panel of PERS-74's read-account-rules: declares `claude.rules` and draws what it is handed. */
export default function Panel({ reads }: PanelProps) {
  const [rules, setRules] = useState<PanelAccountRules | null>(null);
  useEffect(() => reads.subscribe("claude.rules", setRules), [reads]);
  if (!rules) return <p>No rules read</p>;
  return (
    <div data-model-rules-on={String(rules.modelRulesOn)}>
      {rules.accounts.map((account) => (
        <p key={account.accountLabel ?? "none"} data-rule-account={account.accountLabel ?? ""}>
          {account.accountLabel}: use {account.useWhen.use}
          {account.useWhen.when.map((c) => ` ${c.k}`).join("")}; runs only{" "}
          {(account.modelRules?.runsOnly ?? []).join(",") || "-"}; never{" "}
          {(account.modelRules?.neverRuns ?? []).join(",") || "-"}
        </p>
      ))}
    </div>
  );
}
