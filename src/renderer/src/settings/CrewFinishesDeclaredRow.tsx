import * as m from "@shared/i18n/messages.generated";
import { useShellStore } from "../app/store";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";

/** The fork's switch for the app finishing what a crewmate declared (docs/delivery-rigor.md, "A standing merge card call"). */
export function CrewFinishesDeclaredRow() {
  const on = useShellStore((s) => s.crewFinishesDeclared);
  const set = useShellStore((s) => s.setCrewFinishesDeclared);
  const appearanceError = useShellStore((s) => s.appearanceError);
  return (
    <SettingRow
      id="crew-finishes-declared"
      error={appearanceError?.choice === "crewFinishesDeclared" ? appearanceError.message : null}
      title={m.settingsAppearanceCrewFinishesDeclared()}
      description={m.settingsAppearanceCrewFinishesDeclaredDescription()}
      control={
        <Switch
          checked={on}
          aria-label={m.settingsAppearanceCrewFinishesDeclared()}
          onChange={set}
        />
      }
    />
  );
}
