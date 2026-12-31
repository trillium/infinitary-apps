import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { ForkLiveVoiceModels } from "../call/fork_liveVoiceModels";
import type { CoreServices } from "../coreServices";
import type { CoreDispatch } from "../dispatcher";
import type { CoreEventSink } from "../events";
import { accountModelHandlers } from "./fork_accountModelHandlers";
import { wholeSettingsHandlers } from "./fork_wholeSettingsHandlers";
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

type CheatsheetHandlers = {
  [C in Extract<CoreInvokeChannel, `inf:settings:cursorless-cheatsheet${string}`>]: (
    ...args: InvokeRequest<C>
  ) => InvokeResponse<C>;
};

/** The Cursorless cheatsheet's switch and page address, pushed whole after each write (docs/hats.md, "The cheatsheet"). */
function cursorlessCheatsheetHandlers(
  services: CoreServices,
  emit: CoreEventSink,
): CheatsheetHandlers {
  return {
    "inf:settings:cursorless-cheatsheet:get": () => services.settings.getCursorlessCheatsheet(),
    "inf:settings:cursorless-cheatsheet:set": (setting) => {
      services.settings.setCursorlessCheatsheet(setting);
      emit("inf:settings:cursorless-cheatsheet", services.settings.getCursorlessCheatsheet());
      return services.settings.getCursorlessCheatsheet();
    },
    "inf:settings:cursorless-cheatsheet-page:get": () =>
      services.settings.getCursorlessCheatsheetPage(),
    "inf:settings:cursorless-cheatsheet-page:set": (setting) => {
      services.settings.setCursorlessCheatsheetPage(setting);
      const saved = services.settings.getCursorlessCheatsheetPage();
      emit("inf:settings:cursorless-cheatsheet-page", saved);
      return saved;
    },
  };
}

/** The fork's own request handlers, in one spread of the dispatcher's table so a new one adds no line there. */
export const forkHandlers = (
  services: CoreServices,
  emit: CoreEventSink,
  outer: () => CoreDispatch,
) => ({
  ...typeAtCursorHandlers(services, emit),
  ...voiceServiceHandlers(services),
  ...accountModelHandlers(services, emit),
  ...cursorlessCheatsheetHandlers(services, emit),
  ...wholeSettingsHandlers(outer),
});
