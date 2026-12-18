import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Settings → General's card export switch (docs/card-export.md, "The setting"): whether
 * agents may write a card as a page, on by default. The home keeps it, so every window of
 * every computer reads and changes the one switch. A home built without the setting
 * refuses the read, and the row is then not drawn.
 */
export function CardExportRow() {
  const [unavailable, setUnavailable] = useState(false);
  const save = useSettingSave(() => window.infinitary.settings.getCardExport());
  useEffect(() => {
    void save.refresh(true).catch(() => setUnavailable(true));
  }, [save.refresh]);
  if (unavailable) return null;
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
