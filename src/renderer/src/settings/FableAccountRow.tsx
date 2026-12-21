import type { FableAccountView } from "@shared/fableAccount";
import { formatDateTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useId } from "react";
import { Button, Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Settings → Intelligence → Subscriptions: the Fable account
 * (docs/use-when.md, "The Fable account"). Its switch, the select that
 * gives Fable to one Claude login and Swap now are native controls, so the
 * keyboard reaches each. `accountsKey` changes whenever an account is
 * added, removed or switched, and the row reads the rule again then.
 */

const CONTROL: React.CSSProperties = {
  font: "inherit",
  color: "var(--fg-1)",
  background: "var(--bg-2)",
  border: "1px solid var(--line-2)",
  borderRadius: "var(--radius-s)",
  padding: "var(--space-1) var(--space-2)",
};

export function FableAccountRow({ accountsKey }: { accountsKey: string }) {
  const save = useSettingSave(() => window.infinitary.accounts.fable());
  // biome-ignore lint/correctness/useExhaustiveDependencies: accountsKey is the read's trigger, not an input.
  useEffect(() => {
    void save.refresh();
  }, [save.refresh, accountsKey]);
  const view = save.value;
  if (!view) return null;
  return <FableForm view={view} save={save} />;
}

function FableForm({
  view,
  save,
}: {
  view: FableAccountView;
  save: ReturnType<typeof useSettingSave<FableAccountView>>;
}) {
  const chooseId = useId();
  const change = (next: Parameters<typeof window.infinitary.accounts.setFable>[0]) =>
    void save.save(() => window.infinitary.accounts.setFable(next));
  const choosing = view.logins.length >= 2;
  const state =
    view.holder && view.nextSwapAt !== undefined
      ? m.settingsFableHolds({
          account: view.holder,
          when: formatDateTime(view.nextSwapAt, {
            weekday: "long",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          }),
        })
      : choosing
        ? null
        : m.settingsFableNeedsTwo();
  return (
    <SettingRow
      id="fable-account"
      title={m.settingsFableTitle()}
      description={m.settingsFableDescription()}
      error={save.error}
      control={
        <Switch
          aria-label={m.settingsFableTitle()}
          checked={view.on}
          disabled={save.saving}
          onChange={(on) => change({ on })}
        />
      }
      detail={
        view.on ? (
          <div
            data-fable-account={view.holder ?? ""}
            style={{ display: "grid", gap: "var(--space-2)", marginTop: "var(--space-3)" }}
          >
            {state ? (
              <span role="status" style={{ color: "var(--fg-2)" }}>
                {state}
              </span>
            ) : null}
            {choosing ? (
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "var(--space-3)",
                  alignItems: "center",
                }}
              >
                <label
                  htmlFor={chooseId}
                  style={{ display: "inline-flex", gap: "var(--space-2)", alignItems: "center" }}
                >
                  {m.settingsFableChooseLabel()}
                  <select
                    id={chooseId}
                    value={view.holder ?? ""}
                    disabled={save.saving}
                    onChange={(event) => {
                      if (event.target.value) change({ login: event.target.value });
                    }}
                    style={CONTROL}
                  >
                    {view.holder ? null : <option value="">{m.settingsFableNotChosen()}</option>}
                    {view.logins.map((login) => (
                      <option key={login} value={login}>
                        {login}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  variant="secondary"
                  size="sm"
                  pending={save.saving}
                  onClick={() => change({ swap: true })}
                >
                  {m.settingsFableSwapNow()}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null
      }
    />
  );
}
