import * as m from "@shared/i18n/messages.generated";
import type { ShortReloadSettings } from "@shared/shortReload";
import { useEffect, useState } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";

/**
 * Settings → General's Short reload after a condense (docs/orchestrator-contract.md,
 * "The short reload"): on in every home. A window controlling a home without
 * the setting shows no row.
 */
export function ShortReloadRow() {
  const [setting, setSetting] = useState<ShortReloadSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    void window.infinitary.settings
      .getShortReload()
      .then((read) => {
        if (live) setSetting(read);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!setting) return null;
  return (
    <SettingRow
      id="short-reload"
      error={error}
      title={m.settingsShortReload()}
      description={m.settingsShortReloadDescription()}
      control={
        <Switch
          aria-label={m.settingsShortReload()}
          checked={setting.enabled}
          disabled={saving}
          onChange={(enabled) => {
            setSaving(true);
            setError(null);
            void window.infinitary.settings
              .setShortReload({ enabled })
              .then(setSetting)
              .catch((caught: unknown) =>
                setError(caught instanceof Error ? caught.message : String(caught)),
              )
              .finally(() => setSaving(false));
          }}
        />
      }
    />
  );
}
