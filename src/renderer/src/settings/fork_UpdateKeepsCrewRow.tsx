import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Whether a Claude crewmate's conversation is kept when an update changes
 * what it would be served (docs/claude-client.md, "A conversation kept across
 * an update"). A home too old for the switch answers no value, so a window
 * that controls one draws no row.
 */
export function ForkUpdateKeepsCrewRow() {
  const save = useSettingSave(() => window.infinitary.settings.getUpdateKeepsCrew());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="update-keeps-crew"
      error={save.error}
      title={m.settingsUpdateKeepsCrewTitle()}
      description={m.settingsUpdateKeepsCrewDescription()}
      control={
        <Switch
          aria-label={m.settingsUpdateKeepsCrewTitle()}
          checked={save.value}
          onChange={(enabled) =>
            void save.save(
              () => window.infinitary.settings.setUpdateKeepsCrew(enabled),
              () => enabled,
            )
          }
        />
      }
    />
  );
}
