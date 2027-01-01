import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { ForkLiveVoiceModels } from "../call/fork_liveVoiceModels";
import type { CoreServices } from "../coreServices";
import type { CoreEventSink } from "../events";
import { aboutBuildVersion, setAboutBuildVersion } from "../storage/fork_aboutBuildVersion";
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

type AboutBuildVersionHandlers = {
  [C in Extract<CoreInvokeChannel, `inf:settings:about-build-version:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => InvokeResponse<C>;
};

/** The switch for the version About Infinitary shows (docs/alpha.md, "Fork versions"), pushed so every window's own About follows a press made anywhere. */
function aboutBuildVersionHandlers(
  { settings }: Pick<CoreServices, "settings">,
  emit: CoreEventSink,
): AboutBuildVersionHandlers {
  return {
    "inf:settings:about-build-version:get": () => aboutBuildVersion(settings),
    "inf:settings:about-build-version:set": (enabled) => {
      setAboutBuildVersion(settings, enabled);
      const saved = aboutBuildVersion(settings);
      emit("inf:settings:about-build-version", saved);
      return saved;
    },
  };
}

/** The fork's own request handlers, in one spread of the dispatcher's table so a new one adds no line there. */
export const forkHandlers = (services: CoreServices, emit: CoreEventSink) => ({
  ...typeAtCursorHandlers(services, emit),
  ...voiceServiceHandlers(services),
  ...accountModelHandlers(services, emit),
  ...aboutBuildVersionHandlers(services, emit),
});
