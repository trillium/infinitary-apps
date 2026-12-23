import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Keep promised steps open (docs/task-capture.md, "Promised steps stay open"),
 * beside the other rows that set how the first mate works. It is the first
 * mate's own switch, read and written at its computer, so every computer's
 * window shows the one the first mate reads.
 */
export function PromisedStepsRow() {
  const save = useSettingSave(() => window.infinitary.settings.getKeepPromisedSteps());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  return (
    <SettingRow
      id="keep-promised-steps"
      error={save.error}
      title={m.settingsAppearanceKeepPromisedSteps()}
      description={m.settingsAppearanceKeepPromisedStepsDescription()}
      control={
        <Switch
          checked={save.value?.on ?? true}
          disabled={save.value === null || save.saving}
          aria-label={m.settingsAppearanceKeepPromisedSteps()}
          onChange={(on) =>
            void save.save(() => window.infinitary.settings.setKeepPromisedSteps(on))
          }
        />
      }
    />
  );
}
