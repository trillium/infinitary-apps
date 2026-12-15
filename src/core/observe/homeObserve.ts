import type { ObserveCardThread } from "@shared/observe";
import type { EventSeam } from "../eventSeam";
import type { HostCapabilities } from "../host";
import { isObserveEnabled } from "./gate";
import {
  type ObserveLiveStatus,
  ObserveService,
  type ObserveServiceOptions,
} from "./observeService";

/**
 * Observe as the app's core starts it (docs/dev-observe.md): on only where
 * `isObserveEnabled` says, reading the first mate's live state and each
 * session's open card threads, and fed every broadcast event through the seam.
 */
export function startHomeObserve(
  options: Pick<
    ObserveServiceOptions,
    "db" | "tasks" | "settings" | "repos" | "crewmateTranscript"
  > & {
    host: Pick<HostCapabilities, "app">;
    firstmate: {
      isBusy: () => ObserveLiveStatus["firstmateBusy"];
      modelRef: () => ObserveLiveStatus["firstmateModel"];
      sessionFile: () => ObserveLiveStatus["firstmateSessionFile"];
    };
    supervisor: { cards: { observeThreads: (sessionId: string) => ObserveCardThread[] } };
    eventSeam: Pick<EventSeam, "attachObserve">;
  },
): ObserveService {
  const { host, firstmate, supervisor, eventSeam, ...stores } = options;
  const observe = new ObserveService({
    enabled: isObserveEnabled({
      packaged: host.app.packaged,
      version: host.app.version,
      env: process.env,
    }),
    ...stores,
    liveStatus: () => ({
      firstmateBusy: firstmate.isBusy(),
      firstmateModel: firstmate.modelRef(),
      firstmateSessionFile: firstmate.sessionFile(),
    }),
    cardThreads: (sessionId) => supervisor.cards.observeThreads(sessionId),
  });
  eventSeam.attachObserve((event) => observe.onEvent(event));
  return observe;
}
