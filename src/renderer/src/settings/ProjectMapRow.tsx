import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Settings → General's Project map (docs/project-stages.md, "The setting"):
 * whether the first mate keeps release stages, gates and goals per project.
 * On by default; turning it off keeps what was recorded and hides it.
 */
export function ProjectMapRow() {
  const save = useSettingSave(() => window.infinitary.settings.getProjectMap());
  // biome-ignore lint/correctness/useExhaustiveDependencies: the refresh handle is stable.
  useEffect(() => {
    void save.refresh();
  }, []);
  return (
    <SettingRow
      id="project-map"
      error={save.error}
      title={m.settingsProjectMap()}
      description={m.settingsProjectMapDescription()}
      control={
        <Switch
          checked={save.value ?? true}
          disabled={save.value === null}
          onChange={(on) =>
            void save.save(
              () => window.infinitary.settings.setProjectMap(on),
              () => on,
            )
          }
        />
      }
    />
  );
}
