import * as m from "@shared/i18n/messages.generated";
import { ConnectorSwitchRow } from "./ConnectorSwitchRow";

/** Serve the crew and account use read (docs/usage-now.md). */
export function ConnectorUsageRow({ changed }: { changed: unknown }) {
  return (
    <ConnectorSwitchRow
      name="usage"
      title={m.settingsConnectorUsage()}
      note={m.settingsConnectorUsageNote()}
      changed={changed}
      read={() => window.infinitary.integrations.connectorUsage()}
      set={(on) => window.infinitary.integrations.setConnectorUsage(on)}
    />
  );
}
