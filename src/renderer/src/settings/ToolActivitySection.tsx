import * as m from "@shared/i18n/messages.generated";
import { TOOL_ACTIVITY_PORT } from "@shared/toolActivity";
import { useEffect, useState } from "react";
import { Switch } from "../design";

/** The contract change a home lists once it keeps the tool call feed (`tool-activity.md`). */
const TOOL_ACTIVITY_CHANGE = "tool-activity";

/**
 * Settings, Integrations, Tool calls on a display (docs/tool-activity.md):
 * the switch of the live page each tool call and Infinitary command shows
 * on, on by default, and where the page answers. A home from before the
 * switch lists no `tool-activity` change, so the box stays away there.
 */
export function ToolActivitySection() {
  const [on, setOn] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    void window.infinitary.app
      .healthcheck()
      .then(async (home) => {
        if (!live || !(home.changes ?? []).includes(TOOL_ACTIVITY_CHANGE)) return;
        const kept = await window.infinitary.settings.getToolActivity();
        if (live) setOn(kept);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (on === null) return null;

  const turn = (next: boolean) => {
    setOn(next);
    void window.infinitary.settings
      .setToolActivity(next)
      .then(setOn)
      .catch(() => setOn(!next));
  };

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
        <Switch checked={on} aria-label={m.settingsToolActivityToggle()} onChange={turn} />
      </div>
      <p className="fm-integrations-door-note" data-tool-activity-note="">
        {on
          ? m.settingsToolActivityWhere({ port: String(TOOL_ACTIVITY_PORT) })
          : m.settingsToolActivityOff()}
      </p>
    </div>
  );
}
