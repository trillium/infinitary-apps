import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { ForkLiveVoiceModels } from "../call/fork_liveVoiceModels";
import type { CoreServices } from "../coreServices";
import type { CoreEventSink } from "../events";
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

type ProjectCardsHandlers = {
  [C in Extract<CoreInvokeChannel, `inf:settings:project-cards:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => InvokeResponse<C>;
};

/** The Project cards switch, pushed whole after every write (docs/fork_project-cards.md). */
function projectCardsHandlers(
  { settings }: Pick<CoreServices, "settings">,
  emit: CoreEventSink,
): ProjectCardsHandlers {
  return {
    "inf:settings:project-cards:get": () => settings.getProjectCards(),
    "inf:settings:project-cards:set": (setting) => {
      settings.setProjectCards(setting);
      emit("inf:settings:project-cards", settings.getProjectCards());
      return settings.getProjectCards();
    },
  };
}

/** The fork's own request handlers, in one spread of the dispatcher's table so a new one adds no line there. */
export const forkHandlers = (services: CoreServices, emit: CoreEventSink) => ({
  ...typeAtCursorHandlers(services, emit),
  ...voiceServiceHandlers(services),
  ...accountModelHandlers(services, emit),
  ...projectCardsHandlers(services, emit),
});
