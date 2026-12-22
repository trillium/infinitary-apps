import type { ConnectorStatus } from "@shared/connectorStatus";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { Switch } from "../design";

/**
 * Let programs read the first mate's status (docs/connector.md, "The first
 * mate's status"), in Connected services beside the zoom switch: whether a
 * connected program with the read ability may ask the first mate's state,
 * model, context size and last error. On until the person turns it off. It
 * reads the switch again whenever the list of services changes; a home
 * without the switch refuses the read, and the row stays away.
 */
export function ConnectorStatusRow({ changed }: { changed: unknown }) {
  const [status, setStatus] = useState<ConnectorStatus | null>(null);
  useEffect(() => {
    let live = true;
    // `changed` is the list of services this row drew beside: a new one reads again.
    void changed;
    window.infinitary.integrations.connectorStatus().then(
      (read) => live && setStatus(read),
      () => live && setStatus(null),
    );
    return () => {
      live = false;
    };
  }, [changed]);
  if (!status) return null;
  const turn = (on: boolean) => {
    const { integrations } = window.infinitary;
    // A press that fails reads the switch again, so it never shows a state it is not in.
    integrations
      .setConnectorStatus(on)
      .then(setStatus, () => integrations.connectorStatus().then(setStatus));
  };
  return (
    <div className="fm-integrations-inbox-crew" data-connector-status={status.on ? "on" : "off"}>
      <div>
        <div className="fm-integrations-inbox-crew-title">{m.settingsConnectorStatus()}</div>
        <p className="fm-integrations-door-note">{m.settingsConnectorStatusNote()}</p>
      </div>
      <Switch checked={status.on} aria-label={m.settingsConnectorStatus()} onChange={turn} />
    </div>
  );
}
