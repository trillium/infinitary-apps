import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { cardCommandsHome } from "../terminalStep/fork_cardCommandsHome";

type CardCommandsHandlers = {
  [C in Extract<CoreInvokeChannel, `inf:card-commands:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/** Settings, Devices, Card commands (docs/required-actions.md, "Run on a computer from any window"). */
export function cardCommandsHandlers(): CardCommandsHandlers {
  const home = () => {
    const found = cardCommandsHome();
    // i18n-exempt: a refusal read by a developer, never shown
    if (!found) throw new Error("Card commands are not started yet.");
    return found;
  };
  return {
    "inf:card-commands:get": () => home().view(),
    "inf:card-commands:set": (change) => home().change(change),
  };
}
