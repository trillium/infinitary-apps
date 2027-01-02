import { SLOW_CALL_LIMITS, type SlowCallLimit } from "@shared/fork_slowCalls";
import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { applySlowCallLimit } from "../app/fork_slowCallReports";
import { GroupedPills } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * From how long a function's call is written to the log
 * (docs/fork_slow-calls.md). A home too old for the setting answers no value,
 * so a window that controls one draws no row.
 */
export function ForkSlowCallsRow() {
  const save = useSettingSave(() => window.infinitary.settings.getSlowCallLimit());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="slow-calls"
      error={save.error}
      title={m.settingsSlowCallsTitle()}
      description={m.settingsSlowCallsDescription()}
      control={
        <GroupedPills
          name={m.settingsSlowCallsTitle()}
          htmlName="slow-calls"
          value={String(save.value)}
          options={SLOW_CALL_LIMITS.map((ms) => ({
            value: String(ms),
            label:
              ms === 0
                ? m.settingsSlowCallsOff()
                : m.settingsSlowCallsFrom({ ms: formatNumber(ms) }),
          }))}
          onChange={(value) => {
            const limit = Number(value) as SlowCallLimit;
            void save.save(
              async () => {
                const saved = await window.infinitary.settings.setSlowCallLimit(limit);
                applySlowCallLimit(saved);
                return saved;
              },
              () => limit,
            );
          }}
        />
      }
    />
  );
}
