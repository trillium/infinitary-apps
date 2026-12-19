import type { ConnectorZoom } from "@shared/connectorZoom";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { Switch } from "../design";

/**
 * Let programs zoom your windows (docs/screens.md, "Zoom"), at the top of
 * Connected services: whether a connected program may set the Size of
 * Infinitary's window on any of the person's computers. On until the person
 * turns it off. It reads the switch again whenever the list of services
 * changes; a home without the switch refuses the read, and the row stays away.
 */
export function ConnectorZoomRow({ changed }: { changed: unknown }) {
  const [zoom, setZoom] = useState<ConnectorZoom | null>(null);
  useEffect(() => {
    let live = true;
    // `changed` is the list of services this row drew beside: a new one reads again.
    void changed;
    window.infinitary.integrations.connectorZoom().then(
      (read) => live && setZoom(read),
      () => live && setZoom(null),
    );
    return () => {
      live = false;
    };
  }, [changed]);
  if (!zoom) return null;
  const turn = (on: boolean) => {
    const { integrations } = window.infinitary;
    // A press that fails reads the switch again, so it never shows a state it is not in.
    integrations
      .setConnectorZoom(on)
      .then(setZoom, () => integrations.connectorZoom().then(setZoom));
  };
  return (
    <div className="fm-integrations-inbox-crew" data-connector-zoom={zoom.on ? "on" : "off"}>
      <div>
        <div className="fm-integrations-inbox-crew-title">{m.settingsConnectorZoom()}</div>
        <p className="fm-integrations-door-note">{m.settingsConnectorZoomNote()}</p>
      </div>
      <Switch checked={zoom.on} aria-label={m.settingsConnectorZoom()} onChange={turn} />
    </div>
  );
}
