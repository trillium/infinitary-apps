import type { ConnectorAbility } from "./connector";

/**
 * Who may hold the wake-up seat (docs/connector.md, "The wake-up seat"). The
 * home asks before it seats a program and Settings before it offers the
 * switch, so both give one answer.
 */

/**
 * The ability each of the seat's two tools is served under. A seated program
 * needs both: without `wake_ups` it reads nothing that waits for it, and
 * without `wake_up` it answers nothing, so every wake-up would only wait out
 * its time limit.
 */
export const SEAT_TOOL_ABILITY = {
  wake_ups: "read",
  wake_up: "talk",
} as const satisfies Record<string, ConnectorAbility>;

type SeatCandidate = {
  state: string;
  paused: boolean;
  project?: string | undefined;
  abilities: readonly ConnectorAbility[];
  everything?: boolean | undefined;
};

/** The seat's abilities the service does not hold; none while Allow everything is on. */
export function seatAbilitiesMissing(
  service: Pick<SeatCandidate, "abilities" | "everything">,
): ConnectorAbility[] {
  if (service.everything === true) return [];
  return Object.values(SEAT_TOOL_ABILITY).filter((ability) => !service.abilities.includes(ability));
}

/** Whether a service may hold the seat: connected, not paused, with no project limit, and able to read and answer what waits. */
export function mayHoldSeat(service: SeatCandidate): boolean {
  return (
    service.state === "connected" &&
    !service.paused &&
    service.project === undefined &&
    seatAbilitiesMissing(service).length === 0
  );
}
