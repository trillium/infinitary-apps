import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Whether About Infinitary shows the build's full version (docs/alpha.md,
 * "Fork versions"). A home too old for the switch answers no value, so a
 * window that controls one draws no row.
 */
export function ForkAboutBuildVersionRow() {
  const save = useSettingSave(() => window.infinitary.settings.getAboutBuildVersion());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="about-build-version"
      error={save.error}
      title={m.settingsAboutBuildVersionTitle()}
      description={m.settingsAboutBuildVersionDescription()}
      control={
        <Switch
          aria-label={m.settingsAboutBuildVersionTitle()}
          checked={save.value}
          onChange={(enabled) =>
            void save.save(
              () => window.infinitary.settings.setAboutBuildVersion(enabled),
              () => enabled,
            )
          }
        />
      }
    />
  );
}
