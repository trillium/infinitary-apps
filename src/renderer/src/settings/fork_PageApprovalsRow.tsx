import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Whether a web view page's press that needs the person confirmed is left to
 * the approving devices (docs/web-view.md, "Asking your approving devices").
 * A home too old for the switch answers no value, so a window that controls
 * one draws no row.
 */
export function ForkPageApprovalsRow() {
  const save = useSettingSave(() => window.infinitary.settings.getPageApprovals());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="unattended-page-press"
      error={save.error}
      title={m.settingsPageApprovalsTitle()}
      description={m.settingsPageApprovalsDescription()}
      control={
        <Switch
          aria-label={m.settingsPageApprovalsTitle()}
          checked={save.value}
          onChange={(enabled) =>
            void save.save(
              () => window.infinitary.settings.setPageApprovals(enabled),
              () => enabled,
            )
          }
        />
      }
    />
  );
}
