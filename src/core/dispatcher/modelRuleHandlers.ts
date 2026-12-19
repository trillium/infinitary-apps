import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { offeringKey } from "@shared/modelSlots";
import type { CoreServices } from "../coreServices";
import type { CoreEventSink } from "../events";

type ModelRuleHandlers = {
  [C in Extract<CoreInvokeChannel, "inf:models:use-when">]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/** A model's own Use when rule (docs/use-when.md, "On a model"), saved at the home by its offering key. */
export function modelRuleHandlers(services: CoreServices, emit: CoreEventSink): ModelRuleHandlers {
  return {
    "inf:models:use-when": (key, rule) => {
      // A rule for a model nothing here lists is refused, naming what to pass.
      const view = services.slots.view();
      if (![...view.models, ...view.byName].some((row) => offeringKey(row) === key))
        throw new Error(`No model ${key}: pass a provider/id key from the models list.`);
      services.settings.setModelUseWhen(key, rule);
      emit("inf:models:changed", { ok: true });
      return services.slots.view();
    },
  };
}
