import * as m from "@shared/i18n/messages.generated";
import { useDailyLock } from "../app/dailyLockState";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/** The fork's switch for the daily lock (docs/daily-lock.md), the first mate's computer's for every screen. */
export function DailyLockRow() {
  // The window's live reading, so a confirmation or the first mate's change shows at once.
  const lock = useDailyLock();
  const save = useSettingSave(() => window.infinitary.dailyLock.get());
  // A home without the lock never answers the read, and draws no row.
  if (!lock) return null;
  return (
    <SettingRow
      id="daily-lock"
      error={save.error}
      title={m.settingsDailyLockTitle()}
      description={m.settingsDailyLockDescription()}
      control={
        <Switch
          checked={lock.on}
          disabled={save.saving}
          aria-label={m.settingsDailyLockTitle()}
          onChange={(on) => void save.save(() => window.infinitary.dailyLock.set(on))}
        />
      }
    />
  );
}
