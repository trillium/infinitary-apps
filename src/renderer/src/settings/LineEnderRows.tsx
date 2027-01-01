import * as m from "@shared/i18n/messages.generated";
import { lineEnderWords } from "@shared/lineEnders";
import { useState } from "react";
import { saveLineEnders, useLineEnders } from "../app/lineEndersState";
import { Input, Switch } from "../design";
import { useStoredSave } from "./fork_useStoredSave";
import { ROW_GAP, SettingRow } from "./settingRows";

/** Settings → Keyboard → Line enders (docs/composer.md, "Line enders"): the switch and the words. */
export function LineEnderRows() {
  const { settings: stored, read, refused } = useLineEnders();
  const {
    value: settings,
    error: saveError,
    set: write,
  } = useStoredSave(
    { value: stored, read },
    () => window.infinitary.settings.getLineEnders(),
    saveLineEnders,
  );
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    write({ ...settings, words: lineEnderWords(draft) });
  };
  return (
    <div data-line-ender-settings="" style={{ marginBottom: ROW_GAP }}>
      <SettingRow
        id="line-enders"
        error={saveError ?? refused}
        title={m.settingsKeyboardLineEnders()}
        description={m.settingsKeyboardLineEndersDescription()}
        control={
          <Switch
            aria-label={m.settingsKeyboardLineEnders()}
            checked={read && settings.enabled}
            disabled={!read}
            onChange={(enabled) => write({ ...settings, enabled })}
          />
        }
      />
      <SettingRow
        id="line-ender-words"
        title={m.settingsKeyboardLineEnderWords()}
        description={m.settingsKeyboardLineEnderWordsDescription()}
        control={null}
        below={
          <div style={{ flexBasis: "100%", marginTop: "var(--space-2)" }}>
            <Input
              aria-label={m.settingsKeyboardLineEnderWords()}
              disabled={!read || !settings.enabled}
              value={draft ?? settings.words.join(", ")}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
              onSend={commit}
            />
          </div>
        }
      />
    </div>
  );
}
