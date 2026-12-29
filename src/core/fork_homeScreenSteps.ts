import type { DeviceView } from "@shared/devices";
import { type ComputerNames, type ScreenHolders, screenLock } from "@shared/fork_screenLock";
import type { ScreenStepComputers } from "@shared/fork_screenStep";
import { TERMINAL_HOME_ID } from "@shared/terminalStep";

/**
 * The computers a card's screen step reads on the first mate's computer
 * (`fork_screenStep.ts`): its own name for a host-set step, a terminal
 * step's computer by the id it names, and for the screen lock whether Show
 * screen steps is on and the lock itself. The lock takes every computer's
 * names, so one computer is one screen whichever of its names a step gives,
 * and remembers who holds each screen between reads, so the holding task
 * keeps it until its last pointer step there ends or is put aside. The
 * memory is this process's alone: a restart reads each screen from age.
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
  let holders: ScreenHolders = new Map();
  const names = (): ComputerNames[] => [
    [home.home(), home.system, TERMINAL_HOME_ID],
    ...home
      .devices()
      .map((device) => [
        device.name,
        ...(device.ownName !== undefined ? [device.ownName] : []),
        device.id,
      ]),
  ];
  return {
    home: home.home,
    named: (id) =>
      id === TERMINAL_HOME_ID
        ? home.home()
        : home.devices().find((device) => device.id === id)?.name,
    lockOn: () => home.appearance().screenSteps !== false,
    lock: (open) => {
      // Most reads find no pointer step, and the computer list is read only when one is.
      const pointer = open.some((card) => card.screenStep?.input === "pointer");
      const read = screenLock(open, pointer ? names() : [], holders);
      holders = read.holders;
      return new Map([...read.waits].map(([id, holding]) => [id, holding.id]));
    },
  };
}

/**
 * Sends the card list again each time Show screen steps moves, since the
 * wait marks on it follow the switch (`withScreenWaits`): the windows then
 * hold back, or bring back, the waiting steps, and the notifiers tell a step
 * once its mark goes. Returns the stop.
 */
export function sendCardsAsScreenStepsMoves(
  preferences: {
    subscribe(
      listener: (value: { appearance: { screenSteps?: boolean | undefined } }) => void,
    ): () => void;
  },
  appearance: { screenSteps?: boolean | undefined },
  send: () => void,
): () => void {
  let on = appearance.screenSteps !== false;
  return preferences.subscribe((value) => {
    const now = value.appearance.screenSteps !== false;
    if (now === on) return;
    on = now;
    send();
  });
}
