import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Settings → Intelligence → Subscriptions: whether the first mate's
 * allowance card and a task's could-not-start line offer Use anyway when an
 * account with room is held by its Use when rule alone (docs/use-when.md,
 * "Use anyway"). On by default; a home too old for the switch answers no
 * value, so a window that controls one draws no row.
 */
export function UseAnywayRow() {
  const save = useSettingSave(() => window.infinitary.accounts.anywayOffer());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="use-anyway"
      error={save.error}
      title={m.settingsUseAnywayTitle()}
      description={m.settingsUseAnywayDescription()}
      control={
        <Switch
          aria-label={m.settingsUseAnywayTitle()}
          checked={save.value}
          onChange={(on) =>
            void save.save(
              () => window.infinitary.accounts.setAnywayOffer(on),
              () => on,
            )
          }
        />
      }
    />
  );
}
