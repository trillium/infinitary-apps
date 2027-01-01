import { AxiChannel, type AxiChannelOptions } from "../axi/channel";
import type { HostCommands } from "./fork_crewHost";

/**
 * The command channel of the crew's shells in a crew host
 * (docs/helper/fork_crew-host.md): `AxiChannel`, whose start empties its keys
 * folder, over the host's own one. A shell keeps the key it was given while its
 * host lives, whichever app or other host starts meanwhile.
 *
 * It offers no load claim and no browser: the load line is the app's, and the
 * crewmates that need either do not run here yet.
 */
export async function openHostCommands(
  options: Pick<AxiChannelOptions, "spawner" | "binDir" | "version" | "keysDir">,
): Promise<HostCommands> {
  const channel = await AxiChannel.open(options);
  return {
    commands: {
      keepsBrowserEngine: false,
      grant: (task, { integrations, files, clientCopy, secretsCatalog, secrets }) => ({
        shell: channel.grant(task, {
          ...(integrations ? { integrations } : {}),
          ...(files ? { files } : {}),
          ...(clientCopy ? { clientCopy } : {}),
          ...(secretsCatalog ? { secretsCatalog } : {}),
          ...(secrets ? { secrets } : {}),
        }),
      }),
      grantAppTools: (task, appTools, appHome) => channel.grantAppTools(task, appTools, appHome),
      close: (task) => channel.revoke(task),
    },
    close: () => channel.close(),
  };
}
