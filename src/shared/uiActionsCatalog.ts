import { ACTIONS, type ActionName } from "./actions";
import type { UiAction } from "./uiActions";

/** A catalog line is an action that needs a value or a choice, so it is refused in words until it can run. */
export const CATALOG_UI_ACTIONS: readonly UiAction[] = (Object.keys(ACTIONS) as ActionName[]).map(
  (name) => ({
    id: `action.${name}`,
    channels: [ACTIONS[name].change, ...(ACTIONS[name].channels ?? [])].flatMap((channel) =>
      channel ? [channel] : [],
    ),
    run: "input",
  }),
);
