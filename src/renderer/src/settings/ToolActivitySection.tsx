import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import { TOOL_ACTIVITY_PORT } from "@shared/toolActivity";
import { useEffect, useState } from "react";
import { Switch } from "../design";
import { SettingError } from "./settingRows";
import { useSettingSave } from "./useSettingSave";

/** The contract change a home lists once it keeps the tool call feed (`tool-activity.md`). */
const TOOL_ACTIVITY_CHANGE = "tool-activity";

/**
 * Settings, Integrations, Tool calls on a display (docs/tool-activity.md):
 * the switch of the live page each tool call and Infinitary command shows
 * on, on by default, and where the page answers. A home from before the
 * switch lists no `tool-activity` change, so the box stays away there.
 */
export function ToolActivitySection() {
  const [kept, setKept] = useState(false);
  const save = useSettingSave(() => window.infinitary.settings.getToolActivity());

  useEffect(() => {
    let live = true;
    void window.infinitary.app
      .healthcheck()
      .then((home) => {
        if (!live || !(home.changes ?? []).includes(TOOL_ACTIVITY_CHANGE)) return;
        setKept(true);
        void save.refresh();
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [save.refresh]);

  if (!kept || save.value === null) return null;
  const on = save.value;

  return (
    <div
      className="fm-forges-box fm-integrations-inbox"
      data-tool-activity-section={on ? "on" : "off"}
    >
      <div className="fm-integrations-inbox-head">
        <div>
          <div className="fm-integrations-inbox-title">{m.settingsToolActivityTitle()}</div>
          <p className="fm-integrations-door-lead">{m.settingsToolActivityIntro()}</p>
        </div>
        <Switch
          checked={on}
          disabled={save.saving}
          aria-label={m.settingsToolActivityToggle()}
          onChange={(enabled) =>
            void save.save(() => window.infinitary.settings.setToolActivity(enabled))
          }
        />
      </div>
      <p className="fm-integrations-door-note" data-tool-activity-note="">
        {on
          ? m.settingsToolActivityWhere({
              port: formatNumber(TOOL_ACTIVITY_PORT, { useGrouping: false }),
            })
          : m.settingsToolActivityOff()}
      </p>
      <SettingError error={save.error} surface="tool-activity" />
    </div>
  );
}
