import type { Core } from "../../src/core/index";

/**
 * Keeps the first mate from taking a turn while a test's home is read. A boot
 * that finds no model for a seeded task wakes it a few seconds in, and with no
 * sign-in to answer on it puts a card of its own in front of the seed's. A
 * computer fast enough has read the home by then; a slower one reads that card.
 */
export function holdFirstmate({ services }: Pick<Core, "services">): void {
  // Every delivery passes this one private method (`FirstmateAgent.drainInbox`).
  const firstmate = services.firstmate as unknown as { drainInbox(): Promise<void> };
  firstmate.drainInbox = async () => {};
}
