import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { ForkLiveVoiceModels } from "../call/fork_liveVoiceModels";
import type { CoreServices } from "../coreServices";
import type { CoreEventSink } from "../events";
import { screenMoveChannels } from "../fork_screenMoveChannels";
import { accountModelHandlers } from "./fork_accountModelHandlers";
import { typeAtCursorHandlers } from "./typeAtCursorHandlers";

type VoiceServiceHandlers = {
  [C in Extract<CoreInvokeChannel, `inf:voice-service:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>>;
};

/** Calls through the person's own voice service (docs/fork_voice-service.md). */
function voiceServiceHandlers({
  liveVoice,
}: Pick<CoreServices, "liveVoice">): VoiceServiceHandlers {
  const service = () => {
    // i18n-exempt: never shown; every home builds this class (`openHomeCalls`)
    if (!(liveVoice instanceof ForkLiveVoiceModels)) throw new Error("no voice service here");
    return liveVoice.service;
  };
  return {
    "inf:voice-service:get": () => service().view(),
    "inf:voice-service:set": (settings) => service().set(settings),
  };
}

/** The fork's own request handlers, in one spread of the dispatcher's table so a new one adds no line there. */
export const forkHandlers = (
  services: CoreServices,
  emit: CoreEventSink,
  windowRun: (
    ...args: InvokeRequest<"inf:window:run">
  ) => InvokeResponse<"inf:window:run"> | Promise<InvokeResponse<"inf:window:run">>,
) => ({
  ...typeAtCursorHandlers(services, emit),
  ...voiceServiceHandlers(services),
  ...accountModelHandlers(services, emit),
  ...screenMoveChannels({
    run: async (command, front, on, target) => await windowRun(command, front, on, target),
    on: () => services.connector.store.moveOn(),
    keyOf: (ref) => (services.tasks.get(ref) ?? services.tasks.byKey(ref))?.key ?? undefined,
  }),
});
