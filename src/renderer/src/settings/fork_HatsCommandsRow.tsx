import type { CursorlessEngineSettings } from "@shared/cursorlessEngine";
import * as m from "@shared/i18n/messages.generated";
import { Switch } from "../design";
import {
  cursorlessEngineView,
  saveCursorlessEngine,
  useCursorlessEngine,
} from "../hats/cursorlessEngineState";
import { useStoredSave } from "./fork_useStoredSave";
import { SettingRow } from "./settingRows";

const isOn = (settings: CursorlessEngineSettings) => settings.hatsCommandsTurnOn !== false;

/**
 * Hats commands turn Cursorless on (docs/hats.md). It matters while Cursorless
 * is off, so that switch never greys it; only an unread row does.
 */
export function ForkHatsCommandsRow() {
  const stored = useCursorlessEngine();
  const save = useStoredSave(
    { value: isOn(stored.settings), read: stored.read },
    () => window.infinitary.settings.getCursorlessEngine().then(isOn),
    (on) =>
      saveCursorlessEngine({ ...cursorlessEngineView().settings, hatsCommandsTurnOn: on }).then(
        isOn,
      ),
  );
  const title = m.settingsKeyboardCursorlessCommandsTurnOn();
  return (
    <SettingRow
      id="cursorless-commands-turn-on"
      error={save.error ?? stored.refused}
      title={title}
      description={m.settingsKeyboardCursorlessCommandsTurnOnDescription({
        toggle: m.commandHatsToggle(),
        lineHeight: m.commandHatsLineHeight(),
      })}
      control={
        <Switch
          aria-label={title}
          checked={save.value}
          disabled={!stored.read}
          onChange={save.set}
        />
      }
    />
  );
}
