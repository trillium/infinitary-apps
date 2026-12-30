import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Whether `infinitary-axi account` and a connected program's add_connection may set up accounts
 * (docs/helper/fork_account-commands.md). A home too old for the switch answers no value, so a
 * window that controls one draws no row.
 */
export function ForkAccountSetupRow() {
  const save = useSettingSave(() => window.infinitary.settings.getAccountSetup());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="account-setup"
      error={save.error}
      title={m.settingsAccountSetupTitle()}
      description={m.settingsAccountSetupDescription()}
      control={
        <Switch
          aria-label={m.settingsAccountSetupTitle()}
          checked={save.value}
          disabled={save.saving}
          onChange={(enabled) =>
            void save.save(() => window.infinitary.settings.setAccountSetup(enabled))
          }
        />
      }
    />
  );
}
