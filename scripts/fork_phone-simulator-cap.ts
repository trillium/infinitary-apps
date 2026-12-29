/**
 * How many simulators the phone gate starts at once: `holds`, what `phoneLanes` reads this Mac to hold, or fewer when
 * the Mac's phone runner sets `INFINITARY_PHONE_SIMULATORS`. `phoneLanes` assumes the Mac runs nothing else, as
 * upstream's dedicated phone VMs do; one of the fork's phone runners shares a 20-core, 64 GiB Mac with crew work,
 * where that reading gives five simulators and fills it. The runner passes its own environment to every job, so the
 * cap lives with the Mac's runner and phone.yml names none; it lowers the number and never raises it past what the
 * Mac holds. Unset or empty keeps upstream's default, and `--simulators` given on the command line still wins over both.
 */
export function phoneSimulatorPlaces(env: NodeJS.ProcessEnv, holds: number): number {
  const asked = env.INFINITARY_PHONE_SIMULATORS;
  if (!asked) return holds;
  // A typo must stop the gate rather than fall back to the Mac's own reading, which is what the cap exists to lower.
  if (!/^[1-9][0-9]*$/.test(asked)) {
    throw new Error(`INFINITARY_PHONE_SIMULATORS must be a whole number of at least 1, not "${asked}"`);
  }
  return Math.min(Number(asked), holds);
}
