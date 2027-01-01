import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Whether a saved setup token is tried before the card that asks to sign in once more (docs/claude-client.md, "Accounts connected before the update"). A home too old for
 * the switch answers no value, so a window that controls one draws no row.
 */
export function ForkSavedTokenFirstRow() {
  const save = useSettingSave(() => window.infinitary.settings.getSavedTokenFirst());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="saved-token-first"
      error={save.error}
      title={m.settingsSavedTokenFirstTitle()}
      description={m.settingsSavedTokenFirstDescription()}
      control={
        <Switch
          aria-label={m.settingsSavedTokenFirstTitle()}
          checked={save.value}
          onChange={(enabled) =>
            void save.save(
              () => window.infinitary.settings.setSavedTokenFirst(enabled),
              () => enabled,
            )
          }
        />
      }
    />
  );
}
