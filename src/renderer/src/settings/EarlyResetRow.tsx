import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Whether a limit that reset before its named time restarts the work it
 * stopped (docs/quota.md, "A limit that resets early"). A home too old for
 * the switch answers no value, so a window that controls one draws no row.
 */
export function EarlyResetRow() {
  const save = useSettingSave(() => window.infinitary.settings.getEarlyReset());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="early-reset"
      error={save.error}
      title={m.settingsEarlyResetTitle()}
      description={m.settingsEarlyResetDescription()}
      control={
        <Switch
          aria-label={m.settingsEarlyResetTitle()}
          checked={save.value}
          onChange={(enabled) =>
            void save.save(
              () => window.infinitary.settings.setEarlyReset(enabled),
              () => enabled,
            )
          }
        />
      }
    />
  );
}
