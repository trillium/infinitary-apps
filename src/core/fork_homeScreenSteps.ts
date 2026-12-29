import type { DeviceView } from "@shared/devices";
import type { ScreenStepComputers } from "@shared/fork_screenStep";
import { TERMINAL_HOME_ID } from "@shared/terminalStep";

/**
 * The computers a card's screen step reads on the first mate's computer
 * (`fork_screenStep.ts`): its own name for a host-set step, a terminal
 * step's computer by the id it names, and for the screen lock whether Show
 * screen steps is on and every computer's names, so one computer is one
 * screen whichever of its names a step gives.
 */
export function homeScreenStepComputers(home: {
  /** The name the first mate's computer shows: the one the captain chose, or its system's. */
  home: () => string;
  /** Its system's own name. */
  system: string;
  devices: () => readonly Pick<DeviceView, "id" | "name" | "ownName">[];
  /** Settings, General: Show screen steps is on unless set off. */
  appearance: () => { screenSteps?: boolean | undefined };
}): ScreenStepComputers {
  return {
    home: home.home,
    named: (id) =>
      id === TERMINAL_HOME_ID
        ? home.home()
        : home.devices().find((device) => device.id === id)?.name,
    lockOn: () => home.appearance().screenSteps !== false,
    names: () => [
      [home.home(), home.system, TERMINAL_HOME_ID],
      ...home
        .devices()
        .map((device) => [
          device.name,
          ...(device.ownName !== undefined ? [device.ownName] : []),
          device.id,
        ]),
    ],
  };
}
