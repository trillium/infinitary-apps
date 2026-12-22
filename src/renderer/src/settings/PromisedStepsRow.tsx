import * as m from "@shared/i18n/messages.generated";
import { useShellStore } from "../app/store";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";

/** Keep promised steps open (docs/task-capture.md, "Promised steps stay open"), beside the other first-mate rows of Appearance. */
export function PromisedStepsRow() {
  const on = useShellStore((s) => s.keepPromisedSteps);
  const set = useShellStore((s) => s.setKeepPromisedSteps);
  const error = useShellStore((s) =>
    s.appearanceError?.choice === "keepPromisedSteps" ? s.appearanceError.message : null,
  );
  return (
    <SettingRow
      id="keep-promised-steps"
      error={error}
      title={m.settingsAppearanceKeepPromisedSteps()}
      description={m.settingsAppearanceKeepPromisedStepsDescription()}
      control={
        <Switch checked={on} aria-label={m.settingsAppearanceKeepPromisedSteps()} onChange={set} />
      }
    />
  );
}
