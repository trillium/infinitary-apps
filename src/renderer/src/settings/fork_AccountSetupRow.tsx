import * as m from "@shared/i18n/messages.generated";
import { ConnectorSwitchRow } from "./ConnectorSwitchRow";

/**
 * Whether `infinitary-axi account` and a connected program's add_connection may set up accounts
 * (docs/helper/fork_account-commands.md), in the command's own box under Let the crew run it.
 * A home too old for the switch refuses the read, and the row stays away.
 */
export function ForkAccountSetupRow({ changed }: { changed: unknown }) {
  return (
    <ConnectorSwitchRow
      name="accounts"
      title={m.settingsAccountSetupTitle()}
      note={m.settingsAccountSetupDescription()}
      changed={changed}
      read={() => window.infinitary.integrations.connectorAccounts()}
      set={(on) => window.infinitary.integrations.setConnectorAccounts(on)}
    />
  );
}
