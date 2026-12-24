import * as m from "@shared/i18n/messages.generated";
import { useShellStore } from "../app/store";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";

/** The fork's switch for the reply keys reaching a task card's Crewmate box (docs/keyboard.md, "Go to the card's reply"). */
export function ReplyKeyCrewmateRow() {
  const on = useShellStore((s) => s.replyKeyCrewmate);
  const set = useShellStore((s) => s.setReplyKeyCrewmate);
  const appearanceError = useShellStore((s) => s.appearanceError);
  return (
    <SettingRow
      id="reply-key-crewmate"
      error={appearanceError?.choice === "replyKeyCrewmate" ? appearanceError.message : null}
      title={m.settingsKeyboardReplyKeyCrewmate()}
      description={m.settingsKeyboardReplyKeyCrewmateDescription()}
      control={
        <Switch checked={on} aria-label={m.settingsKeyboardReplyKeyCrewmate()} onChange={set} />
      }
    />
  );
}
