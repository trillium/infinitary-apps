import type { ConnectorBatch } from "@shared/connectorBatch";
import * as m from "@shared/i18n/messages.generated";
import { useEffect, useState } from "react";
import { Switch } from "../design";

/**
 * Let programs read and finish many cards at once (docs/connector.md, "Many
 * cards in one call"), under Connected services: whether a connected program
 * is served read_cards and done_many. On until the person turns it off. A
 * home without the switch refuses the read, and the row stays away.
 */
export function ConnectorBatchRow({ changed }: { changed: unknown }) {
  const [batch, setBatch] = useState<ConnectorBatch | null>(null);
  useEffect(() => {
    let live = true;
    // `changed` is the list of services this row drew beside: a new one reads again.
    void changed;
    window.infinitary.integrations.connectorBatch().then(
      (read) => live && setBatch(read),
      () => live && setBatch(null),
    );
    return () => {
      live = false;
    };
  }, [changed]);
  if (!batch) return null;
  const turn = (on: boolean) => {
    const { integrations } = window.infinitary;
    // A press that fails reads the switch again, so it never shows a state it is not in.
    integrations
      .setConnectorBatch(on)
      .then(setBatch, () => integrations.connectorBatch().then(setBatch));
  };
  return (
    <div className="fm-integrations-inbox-crew" data-connector-batch={batch.on ? "on" : "off"}>
      <div>
        <div className="fm-integrations-inbox-crew-title">{m.settingsConnectorBatch()}</div>
        <p className="fm-integrations-door-note">{m.settingsConnectorBatchNote()}</p>
      </div>
      <Switch checked={batch.on} aria-label={m.settingsConnectorBatch()} onChange={turn} />
    </div>
  );
}
