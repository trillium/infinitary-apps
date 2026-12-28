import * as m from "@shared/i18n/messages.generated";
import { useShellStore } from "../app/store";
import { Switch } from "../design";
import { SettingRow } from "../settings/settingRows";

/** Settings → Appearance's anon mode switch (docs/fork_anon-mode.md). */
export function AnonModeRow() {
  const anonMode = useShellStore((s) => s.anonMode);
  const setAnonMode = useShellStore((s) => s.setAnonMode);
  const error = useShellStore((s) =>
    s.appearanceError?.choice === "anonMode" ? s.appearanceError.message : null,
  );
  return (
    <SettingRow
      id="anon-mode"
      error={error}
      title={m.settingsAppearanceAnonMode()}
      description={m.settingsAppearanceAnonModeDescription()}
      control={
        <Switch
          checked={anonMode}
          aria-label={m.settingsAppearanceAnonMode()}
          onChange={setAnonMode}
        />
      }
    />
  );
}
