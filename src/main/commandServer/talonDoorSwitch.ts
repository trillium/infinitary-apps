import type { HatsSettings } from "@shared/hats";
import type { CommandServerSwitch } from "./commandServerDoor";

/** The home's core, asked as a method: its dispatch reads its own state. */
type Home = {
  dispatch(channel: "inf:settings:hats:get", args: []): Promise<HatsSettings>;
  dispatch(channel: "inf:settings:card-button-words:get", args: []): Promise<{ enabled: boolean }>;
};
type OnPush = (listener: (channel: string, payload: unknown) => void) => () => void;

/** The Talon door is open while the Cursorless switch or the card button words switch is on. */
export function talonDoorSwitch(home: Home, onPush: OnPush): CommandServerSwitch {
  const enabled = async () => {
    // A rejected hats read is an app still starting, which the door asks again.
    const hats = await home.dispatch("inf:settings:hats:get", []);
    // A first mate without the card button words row rejects this one for good.
    const words = await home.dispatch("inf:settings:card-button-words:get", []).then(
      (row) => row.enabled,
      () => false,
    );
    return hats.enabled || words;
  };
  return {
    enabled,
    onChange: (listener) =>
      onPush((channel) => {
        if (channel === "inf:settings:hats" || channel === "inf:settings:card-button-words")
          void enabled().then(listener, () => {});
      }),
  };
}
