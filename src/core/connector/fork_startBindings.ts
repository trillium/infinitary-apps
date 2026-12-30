import { type ScreenPictureTaken, screenPictures } from "../devices/screenPictures";
import type { Screens } from "../devices/screens";
import type { CoreEventBus } from "../events";
import type { ViewWindows } from "../viewWindows";
import { openHere } from "../windowRunChannels";
import type { Connector } from "./connector";

/**
 * Fork: what the connector is bound to once the core's windows and pushes
 * exist, in one call from the core's start so a new binding adds no line
 * there: the window on this computer a press opens a page in, the screens'
 * pictures, and the app's pushes, from which a sign-in the account jobs run
 * reads the provider's steps (`inf:auth:prompt`, `inf:auth:notice`).
 */
export function startConnectorBindings(
  services: { connector: Connector; screens: Pick<Screens, "reach"> },
  viewWindows: ViewWindows,
  events: Pick<CoreEventBus, "subscribe">,
): void {
  services.connector.opensThrough(openHere(viewWindows));
  const picture: (screen: string) => Promise<ScreenPictureTaken> = screenPictures(
    services.screens,
    viewWindows,
  );
  services.connector.picturesThrough(picture);
  events.subscribe(services.connector.accounts.heard);
}
