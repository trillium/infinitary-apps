import * as m from "@shared/i18n/messages.generated";
import { ConnectorSwitchRow } from "./ConnectorSwitchRow";

/** Let programs move what your screens show (docs/screens.md, "Moving what a screen shows"). */
export function ConnectorMovesRow({ changed }: { changed: unknown }) {
  return (
    <ConnectorSwitchRow
      name="moves"
      title={m.settingsConnectorMoves()}
      note={m.settingsConnectorMovesNote()}
      changed={changed}
      read={() => window.infinitary.integrations.connectorMoves()}
      set={(on) => window.infinitary.integrations.setConnectorMoves(on)}
    />
  );
}
