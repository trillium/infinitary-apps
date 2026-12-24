import * as m from "@shared/i18n/messages.generated";
import { useShellStore } from "../app/store";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";

/** The fork's switch for the screen step tag and the Screen steps command (docs/keyboard.md, "Screen steps"). */
export function ScreenStepsRow() {
  const on = useShellStore((s) => s.screenSteps);
  const set = useShellStore((s) => s.setScreenSteps);
  const appearanceError = useShellStore((s) => s.appearanceError);
  return (
    <SettingRow
      id="screen-steps"
      error={appearanceError?.choice === "screenSteps" ? appearanceError.message : null}
      title={m.settingsAppearanceScreenSteps()}
      description={m.settingsAppearanceScreenStepsDescription()}
      control={
        <Switch checked={on} aria-label={m.settingsAppearanceScreenSteps()} onChange={set} />
      }
    />
  );
}
