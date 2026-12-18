import * as m from "@shared/i18n/messages.generated";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Settings → General's card export switch (docs/card-export.md, "The setting"): whether
 * agents may write a card as a page, on by default. The home keeps it, so every window of
 * every computer reads and changes the one switch.
 */
export function CardExportRow() {
  const save = useSettingSave(() => window.infinitary.settings.getCardExport());
  return (
    <SettingRow
      id="card-export"
      error={save.error}
      title={m.settingsCardExport()}
      description={m.settingsCardExportDescription()}
      control={
        <Switch
          aria-label={m.settingsCardExport()}
          checked={save.value ?? true}
          disabled={save.value === null || save.saving}
          onChange={(enabled) =>
            void save.save(() => window.infinitary.settings.setCardExport(enabled))
          }
        />
      }
    />
  );
}
