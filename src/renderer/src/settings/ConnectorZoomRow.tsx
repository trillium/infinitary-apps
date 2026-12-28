import * as m from "@shared/i18n/messages.generated";
import { ConnectorSwitchRow } from "./ConnectorSwitchRow";

/** Let programs zoom your windows (docs/screens.md, "Zoom"). */
export function ConnectorZoomRow({ changed }: { changed: unknown }) {
  return (
    <ConnectorSwitchRow
      name="zoom"
      title={m.settingsConnectorZoom()}
      note={m.settingsConnectorZoomNote()}
      changed={changed}
      read={() => window.infinitary.integrations.connectorZoom()}
      set={(on) => window.infinitary.integrations.setConnectorZoom(on)}
    />
  );
}
