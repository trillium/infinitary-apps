import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Whether retiring a standing direction tells the first mate of work its crew stopped or the first mate parked for it (docs/task-board.md, "A stop the crew declared"). A home too old for
 * the switch answers no value, so a window that controls one draws no row.
 */
export function ForkRetiredDirectionWakesRow() {
  const save = useSettingSave(() => window.infinitary.settings.getRetiredDirectionWakes());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="retired-direction-wakes"
      error={save.error}
      title={m.settingsRetiredDirectionWakesTitle()}
      description={m.settingsRetiredDirectionWakesDescription()}
      control={
        <Switch
          aria-label={m.settingsRetiredDirectionWakesTitle()}
          checked={save.value}
          onChange={(enabled) =>
            void save.save(
              () => window.infinitary.settings.setRetiredDirectionWakes(enabled),
              () => enabled,
            )
          }
        />
      }
    />
  );
}
