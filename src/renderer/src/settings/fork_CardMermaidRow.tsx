import * as m from "@shared/i18n/messages.generated";
import { useEffect } from "react";
import { Switch } from "../design";
import { SettingRow } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/**
 * Whether cards draw the graphs written in them as Mermaid text
 * (docs/fork_card-mermaid.md). A home too old for the switch answers no value,
 * so a window that controls one draws no row.
 */
export function ForkCardMermaidRow() {
  const save = useSettingSave(() => window.infinitary.settings.getCardMermaid());
  useEffect(() => {
    void save.refresh();
  }, [save.refresh]);
  if (save.value === null) return null;
  return (
    <SettingRow
      id="card-mermaid"
      error={save.error}
      title={m.settingsCardMermaidTitle()}
      description={m.settingsCardMermaidDescription()}
      control={
        <Switch
          aria-label={m.settingsCardMermaidTitle()}
          checked={save.value}
          onChange={(enabled) =>
            void save.save(
              () => window.infinitary.settings.setCardMermaid(enabled),
              () => enabled,
            )
          }
        />
      }
    />
  );
}
