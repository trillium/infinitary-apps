import * as m from "@shared/i18n/messages.generated";
import { ConnectorSwitchRow } from "./ConnectorSwitchRow";

/** Let programs read the first mate's status (docs/connector.md, "The first mate's status"). */
export function ConnectorStatusRow({ changed }: { changed: unknown }) {
  return (
    <ConnectorSwitchRow
      name="status"
      title={m.settingsConnectorStatus()}
      note={m.settingsConnectorStatusNote()}
      changed={changed}
      read={() => window.infinitary.integrations.connectorStatus()}
      set={(on) => window.infinitary.integrations.setConnectorStatus(on)}
    />
  );
}
