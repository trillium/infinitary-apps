import * as m from "@shared/i18n/messages.generated";
import { ConnectorSwitchRow } from "./ConnectorSwitchRow";

/** Let programs read and finish many cards at once (docs/connector.md, "Many cards in one call"). */
export function ConnectorBatchRow({ changed }: { changed: unknown }) {
  return (
    <ConnectorSwitchRow
      name="batch"
      title={m.settingsConnectorBatch()}
      note={m.settingsConnectorBatchNote()}
      changed={changed}
      read={() => window.infinitary.integrations.connectorBatch()}
      set={(on) => window.infinitary.integrations.setConnectorBatch(on)}
    />
  );
}
