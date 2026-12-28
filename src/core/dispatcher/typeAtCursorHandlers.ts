import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";
import type { CoreEventSink } from "../events";

type TypeAtCursorHandlers = {
  [C in Extract<
    CoreInvokeChannel,
    "inf:settings:type-at-cursor:get" | "inf:settings:type-at-cursor:set"
  >]: (...args: InvokeRequest<C>) => InvokeResponse<C>;
};

/** The switch for typing at the cursor in an input box (`docs/hats.md`), a row of its own beside the hats row. */
export function typeAtCursorHandlers(
  services: CoreServices,
  emit: CoreEventSink,
): TypeAtCursorHandlers {
  return {
    "inf:settings:type-at-cursor:get": () => services.settings.getTypeAtCursor(),
    "inf:settings:type-at-cursor:set": (on) => {
      services.settings.setTypeAtCursor(on);
      // The hats push is what a window re-reads the switch on, so every window learns it at once.
      emit("inf:settings:hats", services.settings.getHats());
      return services.settings.getTypeAtCursor();
    },
  };
}
