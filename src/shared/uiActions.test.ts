import { describe, expect, it } from "vitest";
import contract from "../../docs/contract.json";
import { COMMAND_IDS } from "./keyboard";
import { UI_ACTIONS, uiActionOf } from "./uiActions";
import { CATALOG_UI_ACTIONS } from "./uiActionsCatalog";
import { NOT_AN_ACTION } from "./uiActionsNot";

/** Intent: the captain's Dec 17 words, "each action has the ability to be tied to a command", and the check that refuses a new action without an id. */
describe("every action has a command id", () => {
  const requests: Record<string, { effect: string }> = contract.requests;
  const channels = Object.keys(requests);
  /** A channel that only reads changes nothing a person did, so it needs no id. */
  const reads = new Set(channels.filter((channel) => requests[channel]?.effect === "read"));
  const withId = new Set(
    [...UI_ACTIONS, ...CATALOG_UI_ACTIONS].flatMap((action) => action.channels),
  );

  it("gives every contract channel an action id or lists it as no action", () => {
    const missing = channels.filter(
      (channel) => !withId.has(channel) && !NOT_AN_ACTION.has(channel) && !reads.has(channel),
    );
    expect(
      missing,
      `Give each channel a catalog line in src/shared/actions.ts or a card, task, chat or window row in src/shared/uiActions.ts, or list it in src/shared/uiActionsNot.ts with the reason no person takes it: ${missing.join(", ")}`,
    ).toEqual([]);
  });

  it("lists no channel as both an action and no action, nor one the contract lacks", () => {
    expect(
      [...NOT_AN_ACTION].filter((channel) => withId.has(channel) || reads.has(channel)),
    ).toEqual([]);
    // A catalog line may name a window's own request, which the core contract does not hold.
    const rowChannels = UI_ACTIONS.flatMap((action) => action.channels);
    expect(
      [...NOT_AN_ACTION, ...rowChannels].filter((channel) => !channels.includes(channel)),
    ).toEqual([]);
  });

  it("keeps each id once, a window command's id real and an action id in its own namespace", () => {
    const ids = [...UI_ACTIONS, ...CATALOG_UI_ACTIONS].map((action) => action.id);
    expect(new Set(ids).size).toBe(ids.length);
    const commands = new Set<string>(COMMAND_IDS);
    for (const action of [...UI_ACTIONS, ...CATALOG_UI_ACTIONS]) {
      if (action.run === "window") expect(commands.has(action.id), action.id).toBe(true);
      else expect(action.id.startsWith("action."), action.id).toBe(true);
    }
    expect(uiActionOf("action.task.pin")?.run).toBe("task:pin");
    expect(CATALOG_UI_ACTIONS.find((action) => action.id === "action.device-invite")?.run).toBe(
      "input",
    );
  });
});
