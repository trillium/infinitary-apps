import { type ScreenPictureTaken, screenPictures } from "../devices/screenPictures";
import type { Screens } from "../devices/screens";
import type { CoreEventBus } from "../events";
import type { SecretsSettings } from "../secrets/settings";
import type { ViewWindows } from "../viewWindows";
import { hostActOn, openHere } from "../windowRunChannels";
import type { ProjectChanges } from "../workspace/projectChanges";
import type { Connector } from "./connector";

/**
 * Fork: what the connector is bound to once the core's windows and pushes
 * exist, in one call from the core's start so a new binding adds no line
 * there: the window on this computer a press opens a page in, the screens'
 * pictures, and the app's pushes, from which a sign-in the account jobs run
 * reads the provider's steps (`inf:auth:prompt`, `inf:auth:notice`); and for
 * a program holding admin controls, the windows' own programs, the project
 * changes and a kept secret's hand-over (docs/helper/fork_admin-controls.md).
 */
export function startConnectorBindings(
  services: {
    connector: Connector;
    screens: Pick<Screens, "reach">;
    projectChanges?: Pick<ProjectChanges, "request">;
    secrets?: Pick<SecretsSettings, "firstMateAsks">;
  },
  viewWindows: ViewWindows,
  events: Pick<CoreEventBus, "subscribe">,
): void {
  services.connector.opensThrough(openHere(viewWindows));
  const picture: (screen: string) => Promise<ScreenPictureTaken> = screenPictures(
    services.screens,
    viewWindows,
  );
  services.connector.picturesThrough(picture);
  const { projectChanges, secrets } = services;
  services.connector.adminThrough({
    hostAct: hostActOn(viewWindows),
    ...(projectChanges
      ? { changeProject: (action, value, actor) => projectChanges.request(action, value, actor) }
      : {}),
    ...(secrets ? { give: secrets.firstMateAsks() } : {}),
  });
  events.subscribe(services.connector.accounts.heard);
}
