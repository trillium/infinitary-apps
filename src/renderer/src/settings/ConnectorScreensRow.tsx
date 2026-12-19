import * as m from "@shared/i18n/messages.generated";
import type { ScreensSwitch } from "@shared/screens";
import { useEffect, useState } from "react";
import { Switch } from "../design";

/**
 * Whether connected programs may see and guide the screens (docs/screens.md,
 * "The switch"), at the top of Connected services: on until the person turns
 * it off. It reads the switch again whenever the list of services changes,
 * since every change to it pushes that list.
 */
export function ConnectorScreensRow({ changed }: { changed: unknown }) {
  const [screens, setScreens] = useState<ScreensSwitch | null>(null);
  useEffect(() => {
    let live = true;
    // `changed` is the Integrations view this row drew from: a new one reads again.
    void changed;
    window.infinitary.integrations.connectorScreens().then(
      (read) => live && setScreens(read),
      () => live && setScreens(null),
    );
    return () => {
      live = false;
    };
  }, [changed]);
  if (!screens) return null;
  const turn = (on: boolean) => {
    const { integrations } = window.infinitary;
    // A press that fails reads the switch again, so it never shows a state it is not in.
    integrations
      .setConnectorScreens(on)
      .then(setScreens, () => integrations.connectorScreens().then(setScreens));
  };
  return (
    <div className="fm-integrations-inbox-crew" data-connector-screens={screens.on ? "on" : "off"}>
      <div>
        <div className="fm-integrations-inbox-crew-title">{m.settingsConnectorScreens()}</div>
        <p className="fm-integrations-door-note">{m.settingsConnectorScreensNote()}</p>
      </div>
      <Switch checked={screens.on} aria-label={m.settingsConnectorScreens()} onChange={turn} />
    </div>
  );
}
